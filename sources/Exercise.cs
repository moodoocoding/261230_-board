namespace ResearchBoard;
static class Exercise {
    public static object Run(Store db,JsonNode p){
        string dir=db.Root;
        switch(p.S("action")){
            case "fixture":{
                string kind=p.S("format");
                if(kind is not ("hwpx" or "xls" or "xlsx"))throw new InvalidDataException();
                string tmp=Path.Combine(dir,"2026-시험."+kind);
                File.WriteAllBytes(tmp,Program.Asset("testdata."+kind));
                var data=db.Import([tmp]);File.Delete(tmp);return data;
            }
            case "mockPdf":{
                var labels=Enumerable.Range(1,Math.Clamp((int)p.N("number"),1,100)).Select(n=>new {name="시험 증빙 "+p.N("ref")+" ("+n+")",no=n.ToString(),label="예시"}).ToArray();
                string tmp=Path.Combine(dir,"증빙"+p.N("ref")+".pdf");
                File.WriteAllBytes(tmp,Reports.Bundle(db,JsonSerializer.SerializeToNode(new {rows=labels})));
                var data=db.Import([tmp]);File.Delete(tmp);return data;
            }
            case "photo":{
                var pathImg=Path.Combine(dir,"image.png");
                return db.Import([pathImg])[0];
            }
            case "file":
                string file=Path.Combine(dir,"sample.pdf");
                File.WriteAllBytes(file,Reports.Bundle(db,JsonNode.Parse("{\"rows\":[{\"name\":\"연구회 검증 자료\"}]}")));
                var result=db.Import([file]);File.Delete(file);return result;
            case "report":
                File.WriteAllBytes(Path.Combine(dir,p.S("name")+".xlsx"),Reports.Ledger(p));
                if(p.S("name")=="official"){
                    string imagePath=Path.Combine(dir,"image.png");
                    var encoder=new System.Windows.Media.Imaging.PngBitmapEncoder();
                    using var icon=new MemoryStream(Program.Asset("board.ico"));
                    encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(icon));
                    using(var png=File.Create(imagePath))encoder.Save(png);
                    var image=db.Import([imagePath]);
                    p.A("rows")[1].A("files").Add(JsonSerializer.SerializeToNode(image[0]));
                    File.WriteAllBytes(Path.Combine(dir,"merged.pdf"),Reports.Bundle(db,p));
                }
                return true;
            case "archiveCheck":{
                using var zip=System.IO.Compression.ZipFile.OpenRead(Path.Combine(dir,p.S("name")+".zip"));
                foreach(string ext in new[]{".docx",".xlsx",".pdf",".txt"}){
                    var item=zip.Entries.Single(t=>t.FullName.EndsWith(ext));
                    using var s=item.Open();
                    using var bytes=new MemoryStream();s.CopyTo(bytes);bytes.Position=0;
                    if(ext==".pdf"&&Reports.Count(bytes.ToArray(),"proof.pdf")<1)return false;
                    if(ext is ".docx" or ".xlsx"){
                        using var nested=new System.IO.Compression.ZipArchive(bytes);
                        var main=nested.GetEntry(ext==".docx"?"word/document.xml":"xl/workbook.xml");
                        if(main==null)return false;
                        using var input=main.Open();
                        var xml=System.Xml.Linq.XDocument.Load(input);
                        if(ext==".docx" && p.S("state")=="final" && (xml.Root.Value.Contains("내부 대조용 명단") || !xml.Root.Value.Contains("가상 검증 연구")))return false;
                    }
                }
                return true;
            }
            case "recoverReset":{
                if(db.Load()!=null)throw new Exception("reset data remains");
                try{db.Read(p.S("hash"));throw new Exception("reset blob remains");}catch(InvalidDataException){}
                string f=Directory.GetFiles(Path.Combine(dir,"Backups"),"before-reset-*.sqlite").OrderBy(x=>x).Last();
                var restored=db.Restore(f,"");
                db.Read(p.S("hash"));
                return restored;
            }
            case "backup":
                var path=Path.Combine(dir,"test.rbb");var expected=db.Load().ToJsonString();
                const string password="검증용암호-Board-1";
                db.Backup(path,password);
                using(var other=new Store(Path.Combine(dir,"new"))){
                    try{other.Restore(path,"incorrect");throw new Exception("bad password accepted");}catch(Exception e) when(e.Message!="bad password accepted"){}
                    other.Restore(path,password);
                    if(other.Load().ToJsonString()!=expected)throw new Exception("restore mismatch");
                    other.Snapshot();
                }
                using(var again=new Store(Path.Combine(dir,"new"))){
                    if(again.Load().ToJsonString()!=expected)throw new Exception("reopen mismatch");
                }
                return true;
            default:throw new Exception("unknown check");
        }
    }
}
