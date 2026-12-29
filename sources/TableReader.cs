using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;
using System.Text.RegularExpressions;
using ExcelDataReader;

namespace ResearchBoard;

// A bounded, read-only table reader. No Office automation or execution of embedded objects.
static class TableReader {
    const int Limit=32000000;
    static void Assert(bool ok){if(!ok)throw new InvalidDataException("표 구조가 손상되었거나 읽기 한도를 넘었습니다. 필요한 표만 복사해 주세요.");}
    static ushort U16(byte[] b,int n)=>BitConverter.ToUInt16(b,n);
    static int I32(byte[] b,int n)=>BitConverter.ToInt32(b,n);
    static string Cell(string value)=>Regex.Replace(value??"",@"[\x00-\x1F\s]+"," ").Trim();
    class Compound {
        readonly byte[] data, fat,mini,miniFat;
        readonly int sector;
        public readonly Dictionary<string,(int start,int len)> Map=new(StringComparer.OrdinalIgnoreCase);
        public Compound(byte[] data){
            this.data=data;int exp=U16(data,30);Assert(exp is 9 or 12);sector=1<<exp;
            int count=I32(data,44);Assert(count>0&&count<=109);
            fat=new byte[count*sector];
            for(int i=0;i<count;i++)Buffer.BlockCopy(data,checked((1+I32(data,76+4*i))*sector),fat,i*sector,sector);
            var dir=Chain(I32(data,48),false);
            for(int i=0;i+128<=dir.Length;i+=128){
                int n=U16(dir,i+64);if(n<4||n>64)continue;
                Map.TryAdd(Encoding.Unicode.GetString(dir,i,n-2),(I32(dir,i+116),I32(dir,i+120)));
            }
            mini=Chain(Map["Root Entry"].start,false);miniFat=Chain(I32(data,60),false);
        }
        byte[] Chain(int id,bool small){
            var table=small?miniFat:fat;var src=small?mini:data;
            int size=small?64:sector;using var ms=new MemoryStream();
            var seen=new HashSet<int>();
            while(id>=0){
                Assert(seen.Add(id)&&ms.Length<Limit);
                ms.Write(src,checked((id+(small?0:1))*size),size);
                id=I32(table,checked(id*4));
            }
            return ms.ToArray();
        }
        public byte[] Read(string name){
            var (start,len)=Map[name];Assert(len>=0&&len<=Limit);
            return Chain(start,len<4096)[..len];
        }
    }
    sealed class Table(string caption,int h,int w){
        public string name{get;}=caption;
        public string[][] rows{get;}=Enumerable.Range(0,h).Select(_=>new string[w]).ToArray();
        public void Append(int y,int x,string text){
            if(y<0||x<0||y>=rows.Length||x>=rows[y].Length)return;
            var old=rows[y][x]??"";
            if(old.Length<2000)rows[y][x]=Cell(old+" "+text[..Math.Min(2000,text.Length)]);
        }
    }
    static byte[] Inflate(byte[] raw,int left){
        using var output=new MemoryStream();using var z=new DeflateStream(new MemoryStream(raw),CompressionMode.Decompress);
        var buf=new byte[8192];int n;
        while((n=z.Read(buf))>0){Assert(n+output.Length<=left);output.Write(buf,0,n);}
        return output.ToArray();
    }
    static string Text(byte[] bytes,int start,int length){
        var s=new StringBuilder();
        for(int i=start;i+1<start+length;i+=2){
            var c=U16(bytes,i);
            if(c>=32)s.Append((char)c);
            else if(c is >=1 and <=9 or 11 or 12 or >=14 and <=23){i+=14;s.Append(' ');}
            else s.Append(' ');
        }
        return Cell(s.ToString());
    }
    public static object[] ReadPhotos(byte[] data,Store store){
        Assert(data.Length<=Limit);
        if(I32(data,0)==unchecked((int)0xE011CFD0)){
            // Some files named .hwpx are actually HWP 5 compound documents.
            var hwp=new Compound(data);
            var flags=I32(hwp.Read("FileHeader"),36);
            if((flags&6)!=0)throw new InvalidDataException("암호 또는 배포용 문서입니다.");
            var files=new List<object>();
            int remaining=Limit*3;
            static bool Photo(byte[] b)=>b.Length>8 && (b.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10}) || b[0]==255&&b[1]==216&&b[2]==255 || b[0]==66&&b[1]==77);
            foreach(var name in hwp.Map.Keys.Where(n=>Regex.IsMatch(n,@"^BIN[0-9A-F]{4}\.(jpe?g|png|bmp)$",RegexOptions.IgnoreCase)).OrderBy(n=>n,StringComparer.OrdinalIgnoreCase)){
                Assert(files.Count<100);
                var blob=hwp.Read(name);
                if(!Photo(blob)&&(flags&1)!=0)blob=Inflate(blob,remaining);
                remaining-=blob.Length;Assert(remaining>=0);
                if(Photo(blob))files.Add(store.StagePhoto(blob,name));
            }
            return files.ToArray();
        }
        using var archive=new ZipArchive(new MemoryStream(data),ZipArchiveMode.Read);
        Assert(archive.Entries.Count<=5000&&archive.Entries.Sum(x=>x.Length)<Limit*5L);
        var images=new List<object>();var used=new HashSet<string>();
        long sum=0;
        foreach(var section in archive.Entries.Where(e=>Regex.IsMatch(e.FullName,@"^Contents/section\d+\.xml$")).OrderBy(e=>e.FullName.Length).ThenBy(e=>e.FullName)){
            using var stream=section.Open();
            using var reader=XmlReader.Create(stream,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=Limit});
            var doc=XDocument.Load(reader);
            foreach(var reference in doc.Descendants().Attributes("binaryItemIDRef")){
                if(!used.Add(reference.Value))continue;
                var entry=archive.Entries.FirstOrDefault(e=>e.FullName.StartsWith("BinData/")&&Path.GetFileNameWithoutExtension(e.FullName)==reference.Value&&Regex.IsMatch(e.Name,@"\.(jpe?g|png|bmp)$",RegexOptions.IgnoreCase));
                if(entry==null)continue;
                Assert((sum+=entry.Length)<Limit*3L&&images.Count<100);
                using var src=entry.Open();using var dst=new MemoryStream();src.CopyTo(dst);
                images.Add(store.StagePhoto(dst.ToArray(),entry.Name));
            }
        }
        return images.ToArray();
    }
    public static object Parse(byte[] bytes,string fileName){
        Assert(bytes.Length<=Limit);
        var tables=new List<Table>();var lines=new List<string>();var anchors=new Dictionary<string,string>();int capacity=100000,left=Limit;
        var watch=System.Diagnostics.Stopwatch.StartNew();
        void Tick()=>Assert(watch.Elapsed.TotalSeconds<15);
        Table Add(string name,int h,int w){
            Tick();Assert(h>0&&w>0&&h<=5000&&w<=256&&tables.Count<250&&(capacity-=checked(h*w))>=0);
            var t=new Table(name,h,w);tables.Add(t);return t;
        }
        void Line(string value){if(value.Length>0&&lines.Count<1500)lines.Add(value[..Math.Min(4000,value.Length)]);}
        string format="";
        bool ole=bytes.Length>8&&I32(bytes,0)==unchecked((int)0xE011CFD0);
        Compound compound=ole?new Compound(bytes):null;
        if(compound?.Map.ContainsKey("FileHeader")==true){
            format="HWP";var hdr=compound.Read("FileHeader");
            int flags=I32(hdr,36);
            if((flags&6)!=0)throw new InvalidDataException("암호 또는 배포용 문서입니다. 읽을 수 있는 사본을 선택해 주세요.");
            foreach(string key in compound.Map.Keys.Where(n=>Regex.IsMatch(n,@"^Section\d+$")).OrderBy(n=>n.Length).ThenBy(n=>n)){
                var s=compound.Read(key);if((flags&1)!=0)s=Inflate(s,left);
                left-=s.Length;Assert(left>=0);
                var stack=new Stack<(Table t,int level,int x,int y,int cellLevel)>();
                for(int i=0;i+4<=s.Length;){
                    Tick();int record=I32(s,i);i+=4;
                    int tag=record&1023,level=(record>>10)&1023,len=record>>>20;
                    if(len==4095){len=I32(s,i);i+=4;}
                    Assert(len>=0&&len<=s.Length-i);
                    while(stack.Count>0&&level<stack.Peek().level)stack.Pop();
                    if(tag==77&&len>=8){
                        var table=Add("표 "+(tables.Count+1),U16(s,i+4),U16(s,i+6));
                        stack.Push((table,level,-1,-1,level));
                    }else if(tag==72&&len>=24&&stack.Count>0){
                        var prev=stack.Pop();
                        stack.Push((prev.t,prev.level,U16(s,i+8),U16(s,i+10),level));
                    }else if(tag==67){
                        var value=Text(s,i,len);
                        if(stack.Count>0&&level>stack.Peek().cellLevel){
                            var a=stack.Peek();a.t.Append(a.y,a.x,value);
                        }else Line(value);
                    }
                    i+=len;
                }
            }
        }else{
            using var ms=new MemoryStream(bytes);
            using var zip=ole?null:new ZipArchive(ms,ZipArchiveMode.Read,true);
            if(zip!=null)Assert(zip.Entries.Count<=5000&&zip.Entries.Sum(e=>e.Length)<Limit*5L);
            var sections=zip?.Entries.Where(e=>Regex.IsMatch(e.FullName,@"^Contents/section\d+\.xml$",RegexOptions.IgnoreCase)).OrderBy(e=>e.FullName.Length).ThenBy(e=>e.FullName).ToList();
            if(sections?.Count>0){
                format="HWPX";
                foreach(var entry in sections){
                    Tick();Assert(entry.Length<=left);left-=(int)entry.Length;
                    using var stream=entry.Open();
                    using var reader=XmlReader.Create(stream,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=Limit});
                    var doc=XDocument.Load(reader);
                    string heading="";
                    foreach(var el in doc.Root.Elements()){
                        var line=Cell(string.Join("",el.Descendants().Where(x=>x.Name.LocalName=="t"&&!x.Ancestors().Any(a=>a.Name.LocalName=="tbl")).Select(x=>x.Value)));
                        if(Regex.IsMatch(line,@"^[가-힣]\.\s"))heading=line;
                        foreach(var id in el.Descendants().Attributes("binaryItemIDRef"))anchors.TryAdd(id.Value,heading);
                    }
                    foreach(var el in doc.Descendants().Where(x=>x.Name.LocalName=="tbl")){
                        int h=(int?)el.Attribute("rowCnt")??0,w=(int?)el.Attribute("colCnt")??0;
                        if(h==0||w==0)continue;
                        var tab=Add("표 "+(tables.Count+1),h,w);
                        foreach(var cell in el.Elements().Where(x=>x.Name.LocalName=="tr").SelectMany(e=>e.Elements().Where(x=>x.Name.LocalName=="tc"))){
                            var address=cell.Elements().FirstOrDefault(x=>x.Name.LocalName=="cellAddr");
                            if(address==null)continue;
                            string value=string.Join(" ",cell.Descendants().Where(x=>x.Name.LocalName=="t"&&x.Ancestors().First(a=>a.Name.LocalName=="tc")==cell).Select(x=>x.Value));
                            tab.Append((int)address.Attribute("rowAddr"),(int)address.Attribute("colAddr"),value);
                        }
                    }
                    foreach(var p in doc.Descendants().Where(x=>x.Name.LocalName=="p"&&!x.Ancestors().Any(a=>a.Name.LocalName=="tbl")).Take(1500))
                        Line(Cell(string.Join("",p.Descendants().Where(x=>x.Name.LocalName=="t"&&!x.Ancestors().Any(a=>a.Name.LocalName=="tbl")).Select(x=>x.Value))));
                }
            }else{
                format=ole?"XLS":"XLSX";ms.Position=0;
                Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
                using var excel=ExcelReaderFactory.CreateReader(ms);
                do{
                    int width=Math.Min(excel.FieldCount,80);
                    if(width<1)continue;
                    var entries=new List<string[]>();
                    while(excel.Read()){
                        Tick();Assert(entries.Count<5000&&entries.Count*width<capacity);
                        string[] row=new string[width];
                        for(int j=0;j<width;j++){
                            var val=excel.GetValue(j);
                            string v=val is DateTime dt?dt.ToString("yyyy-MM-dd"):Cell(Convert.ToString(val,CultureInfo.InvariantCulture));
                            if(val is double n&&excel.GetNumberFormatString(j) is string fmt&&Regex.IsMatch(fmt,@"^0[0\-]{1,24}$"))
                                v=n.ToString(fmt,CultureInfo.InvariantCulture);
                            row[j]=v[..Math.Min(2000,v.Length)];
                        }
                        entries.Add(row);
                    }
                    if(entries.Count==0)continue;
                    var t=Add(excel.Name,entries.Count,width);
                    entries.CopyTo(t.rows);
                }while(excel.NextResult());
            }
        }
        return new {format,tables,lines,anchors};
    }
}
