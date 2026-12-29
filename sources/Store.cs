global using System.IO;
global using System.Text;
global using System.Text.Json;
global using System.Text.Json.Nodes;
global using System.Globalization;
using Microsoft.Data.Sqlite;
using System.Security.Cryptography;
using ICSharpCode.SharpZipLib.Zip;

namespace ResearchBoard;
static class Fields {
    public static string S(this JsonNode x,string k) => x?[k]?.ToString() ?? "";
    public static long N(this JsonNode x,string k) => long.TryParse(x.S(k),out long n)?n:0;
    public static JsonArray A(this JsonNode x,string k) => x?[k]?.AsArray() ?? new();
}
sealed class Store : IDisposable {
    public readonly string Root, PathDb;
    SqliteConnection db;
    bool changed;
    public Store(string root) {
        Root=Directory.CreateDirectory(root).FullName;
        PathDb=Path.Combine(root,"board.sqlite");
        db=Connect(PathDb);
        using var cmd=db.CreateCommand();
        cmd.CommandText=@"PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;
          CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY, at TEXT NOT NULL, body TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY, data BLOB NOT NULL);
          CREATE TEMP TABLE picked(id TEXT PRIMARY KEY, data BLOB NOT NULL);";
        cmd.ExecuteNonQuery();
    }
    static SqliteConnection Connect(string file,bool read=false) {
        var cfg=new SqliteConnectionStringBuilder {DataSource=file,Pooling=false,Mode=read?SqliteOpenMode.ReadOnly:SqliteOpenMode.ReadWriteCreate};
        var conn=new SqliteConnection(cfg.ToString());conn.Open();return conn;
    }
    public JsonNode Load() {
        using var cmd=db.CreateCommand();
        cmd.CommandText="SELECT body FROM versions ORDER BY id DESC LIMIT 1";
        var val=(string)cmd.ExecuteScalar();return val==null?null:JsonNode.Parse(val);
    }
    static void Check(JsonNode body) {
        if(body.N("schema") is not (1 or 2) || body["years"] is not JsonObject years || (years.Count>0 && years[body.S("active")]==null))throw new InvalidDataException("이 버전에서 열 수 없는 운영 자료입니다.");
        foreach(var (yr,y) in years) {
            if(!int.TryParse(yr,out int year)||year!=y["group"].N("year")||string.IsNullOrWhiteSpace(y["group"].S("name")))throw new InvalidDataException("연구회 연도가 올바르지 않습니다.");
            foreach(string name in new[]{"plan","members","task","work","events","money","docs","orders","income","history","submissions"})
                if(y[name] is not JsonArray)throw new InvalidDataException("저장 자료에 필요한 목록이 없습니다.");
        }
    }
    public void Save(JsonNode body) {
        Check(body);
        using var tx=db.BeginTransaction();
        using var cmd=db.CreateCommand();cmd.Transaction=tx;
        // Keep file selections outside the permanent database until a record references them.
        cmd.CommandText="SELECT id FROM picked";
        var candidates=new List<string>();
        using(var reader=cmd.ExecuteReader())while(reader.Read())candidates.Add(reader.GetString(0));
        string payload=body.ToJsonString();
        foreach(string hash in candidates.Where(key=>payload.Contains(key,StringComparison.Ordinal))){
            using var promote=db.CreateCommand();promote.Transaction=tx;
            promote.CommandText="INSERT OR IGNORE INTO blobs SELECT id,data FROM picked WHERE id=$id;DELETE FROM picked WHERE id=$id";
            promote.Parameters.AddWithValue("$id",hash);promote.ExecuteNonQuery();
        }
        cmd.CommandText=@"INSERT INTO versions(at,body) VALUES(datetime('now'),$body);
              DELETE FROM versions WHERE id <= (SELECT MAX(id)-25 FROM versions);";
        cmd.Parameters.AddWithValue("$body",payload);cmd.ExecuteNonQuery();tx.Commit();changed=true;
    }
    public object[] Import(string[] paths) {
        var list=new List<object>();
        using var tx=db.BeginTransaction();
        foreach(var path in paths){
            if(new FileInfo(path).Length>256L*1024*1024)throw new InvalidDataException("한 파일은 256MB까지 보관할 수 있습니다. 큰 자료는 경로를 메모에 남겨 주세요.");
            var bytes=File.ReadAllBytes(path);
            if(bytes.Length==0)throw new InvalidDataException("빈 파일은 등록할 수 없습니다.");
            string id=Convert.ToHexString(SHA256.HashData(bytes));
            using var c=db.CreateCommand();c.Transaction=tx;
            c.CommandText="INSERT OR IGNORE INTO picked(id,data) SELECT $id,$data WHERE NOT EXISTS(SELECT 1 FROM blobs WHERE id=$id)";
            c.Parameters.AddWithValue("$id",id);c.Parameters.AddWithValue("$data",bytes);c.ExecuteNonQuery();
            list.Add(new {hash=id,name=Path.GetFileName(path),size=bytes.Length,at=DateTime.Now.ToString("yyyy-MM-dd")});
        }
        tx.Commit();changed=true;return list.ToArray();
    }
    public object StagePhoto(byte[] bytes,string name){
        string id=Convert.ToHexString(SHA256.HashData(bytes));
        using var c=db.CreateCommand();
        c.CommandText="INSERT OR IGNORE INTO picked(id,data) SELECT $id,$data WHERE NOT EXISTS(SELECT 1 FROM blobs WHERE id=$id)";
        c.Parameters.AddWithValue("$id",id);c.Parameters.AddWithValue("$data",bytes);c.ExecuteNonQuery();
        return new {hash=id,name,size=bytes.Length,at=DateTime.Now.ToString("yyyy-MM-dd")};
    }
    public byte[] Read(string key) {
        using var cmd=db.CreateCommand();
        cmd.CommandText="SELECT data FROM blobs WHERE id=$id UNION ALL SELECT data FROM picked WHERE id=$id LIMIT 1";cmd.Parameters.AddWithValue("$id",key);
        var b=cmd.ExecuteScalar() as byte[];
        if(b==null||Convert.ToHexString(SHA256.HashData(b))!=key)throw new InvalidDataException("첨부 사본을 확인할 수 없습니다.");
        return b;
    }
    public string Snapshot(string label="auto") {
        if(!changed&&label=="auto")return null;
        if(Load()==null)return null;
        string dir=Directory.CreateDirectory(Path.Combine(Root,"Backups")).FullName;
        string name=label+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+".sqlite";
        string path=Path.Combine(dir,name);
        using(var dst=Connect(path+".part"))db.BackupDatabase(dst);
        File.Move(path+".part",path);
        if(label=="auto")foreach(var p in Directory.GetFiles(dir,"auto-*.sqlite").OrderByDescending(x=>x).Skip(3))File.Delete(p);
        changed=false;
        return path;
    }
    public string ResetAll() {
        var saved=Load();
        string path=Snapshot("before-reset");
        if(saved!=null){
            if(string.IsNullOrEmpty(path))throw new IOException("초기화 전 백업을 저장하지 못했습니다.");
            using var check=Connect(path,true);using var verify=check.CreateCommand();
            verify.CommandText="PRAGMA quick_check;";
            if((string)verify.ExecuteScalar()!="ok")throw new IOException("초기화 전 백업 검사에 실패했습니다.");
            verify.CommandText="SELECT body FROM versions ORDER BY id DESC LIMIT 1";
            if(!JsonNode.DeepEquals(saved,JsonNode.Parse((string)verify.ExecuteScalar())))throw new IOException("초기화 전 백업 내용을 확인할 수 없습니다.");
        }
        using var cmd=db.CreateCommand();
        cmd.CommandText="PRAGMA secure_delete=ON";cmd.ExecuteNonQuery();
        using var tx=db.BeginTransaction();cmd.Transaction=tx;
        cmd.CommandText="DELETE FROM picked;DELETE FROM blobs;DELETE FROM versions;";
        cmd.ExecuteNonQuery();tx.Commit();changed=false;
        return path==null?"":Path.GetFileName(path);
    }
    public void Backup(string dest,string pass) {
        if(pass.Length<8)throw new InvalidOperationException("백업 암호는 8자 이상 입력해 주세요.");
        var temp=dest+"."+Guid.NewGuid().ToString("N")+".part";
        string snapshot=Path.Combine(Root,Guid.NewGuid().ToString("N")+".sqlite");
        try{
            using(var dst=Connect(snapshot))db.BackupDatabase(dst);
            using(var zip=new ZipOutputStream(File.Create(temp))) {
                zip.Password=pass;zip.SetLevel(3);
                using var src=File.OpenRead(snapshot);
                var entry=new ZipEntry("board.sqlite"){AESKeySize=256,Size=src.Length};
                zip.PutNextEntry(entry);src.CopyTo(zip);zip.CloseEntry();zip.Finish();
            }
            File.Move(temp,dest,true);
        }finally{File.Delete(temp);File.Delete(snapshot);}
    }
    static void VerifyFiles(JsonNode node,HashSet<string> known) {
        if(node is JsonObject obj){
            if(obj.ContainsKey("hash")&&!known.Contains(node.S("hash"))) throw new InvalidDataException("백업에 일부 첨부가 빠져 있습니다.");
            foreach(var kv in obj)VerifyFiles(kv.Value,known);
        }else if(node is JsonArray arr)foreach(var child in arr)VerifyFiles(child,known);
    }
    public JsonNode Restore(string source,string pass) {
        var temp=Path.Combine(Root,Guid.NewGuid().ToString("N")+".tmp");
        try{
            if(source.EndsWith(".sqlite",StringComparison.OrdinalIgnoreCase))File.Copy(source,temp);
            else {
                using var zip=new ICSharpCode.SharpZipLib.Zip.ZipFile(source){Password=pass};
                var entry=zip.GetEntry("board.sqlite");
                if(entry==null || !entry.IsCrypted || entry.AESKeySize!=256)throw new InvalidDataException("연구회 보드 백업을 선택해 주세요.");
                using var src=zip.GetInputStream(entry);using var dst=File.Create(temp);src.CopyTo(dst);
                if(dst.Length!=entry.Size)throw new InvalidDataException("백업 크기가 올바르지 않습니다.");
            }
            using var original=Connect(temp,true);using var cmd=original.CreateCommand();
            cmd.CommandText="PRAGMA trusted_schema=OFF; PRAGMA integrity_check;";
            if((string)cmd.ExecuteScalar()!="ok")throw new InvalidDataException("자료 무결성 점검 실패");
            cmd.CommandText="SELECT body FROM versions ORDER BY id DESC LIMIT 1";
            var state=JsonNode.Parse((string)cmd.ExecuteScalar());Check(state);
            var known=new HashSet<string>();cmd.CommandText="SELECT id,data FROM blobs";
            using(var reader=cmd.ExecuteReader())while(reader.Read()){
                var key=reader.GetString(0);
                if(Convert.ToHexString(SHA256.HashData((byte[])reader[1]))!=key)throw new InvalidDataException("첨부 검증 실패");
                known.Add(key);
            }
            VerifyFiles(state,known);Snapshot("before-restore");using(var clear=db.CreateCommand()){clear.CommandText="DELETE FROM picked";clear.ExecuteNonQuery();}
            original.BackupDatabase(db);changed=true;return state;
        }finally{File.Delete(temp);}
    }
    public void Dispose(){db.Dispose();}
}

