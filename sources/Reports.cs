using System.IO.Compression;
using System.Xml.Linq;
using System.Text.RegularExpressions;
using PdfSharp.Drawing;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;

namespace ResearchBoard;
static class Reports {
    static readonly XNamespace ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    static void Put(XDocument xml,string addr,object value,string formula=null){
        var row=xml.Descendants(ns+"row").First(x=>(string)x.Attribute("r")==addr[1..]);
        var c=row.Elements(ns+"c").FirstOrDefault(x=>(string)x.Attribute("r")==addr);
        if(c==null){
            c=new XElement(ns+"c",new XAttribute("r",addr));
            var next=row.Elements(ns+"c").FirstOrDefault(x=>x.Attribute("r").Value[0]>addr[0]);
            if(next!=null)next.AddBeforeSelf(c);else row.Add(c);
        }
        c.RemoveNodes();
        if(value is string text&&formula==null){
            c.SetAttributeValue("t","inlineStr");c.Add(new XElement(ns+"is",new XElement(ns+"t",text)));
        }else{
            c.SetAttributeValue("t",value is string?"str":"n");
            if(formula!=null)c.Add(new XElement(ns+"f",formula));
            c.Add(new XElement(ns+"v",value));
        }
    }
    public static byte[] Ledger(JsonNode p){
        var data=p.A("rows");var group=p["group"];
        using var ms=new MemoryStream();ms.Write(Program.Asset("form.xlsx"));
        using(var zip=new ZipArchive(ms,ZipArchiveMode.Update,true)){
            XDocument Read(string name){
                using var file=zip.GetEntry(name).Open();return XDocument.Load(file);
            }
            void Write(string name,XDocument doc){
                zip.GetEntry(name).Delete();using var file=zip.CreateEntry(name).Open();doc.Save(file);
            }
            const string path="xl/worksheets/sheet",ref3="'03.집행내역(작성시트)'!";
            var s1=Read(path+"1.xml");var s2=Read(path+"2.xml");var s3=Read(path+"3.xml");
            var year=group.S("year");int extra=Math.Max(0,data.Count-18),last=27+extra;
            if(extra>0){
                var rows=s3.Descendants(ns+"row").ToList();
                var top=rows.First(x=>(int)x.Attribute("r")==27);
                var line=rows.First(x=>(int)x.Attribute("r")==25);
                void Move(XElement row,int number){
                    row.SetAttributeValue("r",number);
                    foreach(var c in row.Elements(ns+"c"))c.SetAttributeValue("r",Regex.Replace(c.Attribute("r").Value,@"\d+$",number.ToString()));
                }
                foreach(var row in rows.Where(x=>(int)x.Attribute("r")>=27))Move(row,(int)row.Attribute("r")+extra);
                for(int j=0;j<extra;j++){var clone=new XElement(line);Move(clone,27+j);top.AddBeforeSelf(clone);}
                foreach(var merge in s3.Descendants(ns+"mergeCell"))merge.SetAttributeValue("ref",Regex.Replace(merge.Attribute("ref").Value,@"\d+",m=>int.Parse(m.Value)<27?m.Value:(int.Parse(m.Value)+extra).ToString()));
                s3.Descendants(ns+"dimension").First().SetAttributeValue("ref","A1:O"+(30+extra));
                var workbook=Read("xl/workbook.xml");
                foreach(var named in workbook.Descendants(ns+"definedName").Where(x=>(string)x.Attribute("localSheetId")=="2"))named.Value=named.Value.Replace("$O$30","$O$"+(30+extra));
                Write("xl/workbook.xml",workbook);
            }
            long support=group.N("budget"),interest=p.N("interest"),total=data.Sum(r=>r.N("amount")),balance=support+interest-total;
            Put(s3,"A2","□ "+year+". 교육연구회 운영 지원금 집행 내역");
            Put(s3,"C3",group.S("name"));Put(s3,"C4",group.S("chair"));Put(s3,"C5",group.S("topic"));
            Put(s3,"L3",support);Put(s3,"L4",interest);Put(s3,"L5",total,"L"+last);Put(s3,"L6",balance,"L3+L4-L5");
            for(int i=0;i<last-9;i++){
                int n=i+9;var r=i<data.Count?data[i]:null;
                if(r!=null){
                    Put(s3,"A"+n,i+1);Put(s3,"B"+n,DateTime.ParseExact(r.S("date"),"yyyy-MM-dd",CultureInfo.InvariantCulture).ToOADate());Put(s3,"C"+n,r.S("name"));
                    Put(s3,"M"+n,r.S("method"));Put(s3,"N"+n,r.S("official"));Put(s3,"O"+n,r.S("no").Length>0?r.S("no"):"증빙 #"+(i+1).ToString("00"));
                    for(int j=0;j<8;j++){
                        var a=r["amounts"][j].GetValue<long>();if(a>0)Put(s3,""+(char)('D'+j)+n,a);
                    }
                }
                Put(s3,"L"+n,r.N("amount"),$"SUM(D{n}:K{n})");
            }
            for(int i=0;i<8;i++){
                string col=((char)('D'+i)).ToString();long v=data.Sum(x=>x["amounts"][i].GetValue<long>());
                Put(s3,col+last,v,$"SUM({col}9:{col}{last-1})");Put(s2,"D"+(7+i),v,ref3+col+last);
            }
            Put(s3,"L"+last,total,$"SUM(L9:L{last-1})");
            Put(s2,"D15",total,"SUM(D7:D14)");Put(s2,"E9",support==0?0:data.Sum(x=>x["amounts"][2].GetValue<long>())/(double)support,"IFERROR(D9/"+ref3+"L3,0)");
            Put(s2,"B4",group.S("name"),ref3+"C3");
            Put(s1,"A2",year+". 교육연구회 정산 보고서");Put(s1,"B4",group.S("name"),ref3+"C3");var start=DateTime.ParseExact(group.S("start"),"yyyy-MM-dd",CultureInfo.InvariantCulture);
            var end=DateTime.ParseExact(group.S("finish"),"yyyy-MM-dd",CultureInfo.InvariantCulture);
            Put(s1,"B5",start.Day==1&&end.Day==DateTime.DaysInMonth(end.Year,end.Month)?$"{start.Year}. {start.Month}. ~ {end.Month}.":group.S("start")+" ~ "+group.S("finish"));
            Put(s1,"A9",support,ref3+"L3");Put(s1,"B9",interest,ref3+"L4");Put(s1,"C9",total,ref3+"L"+last);Put(s1,"D9",balance,ref3+"L6");
            Put(s1,"A11",year+"년 교육연구회 운영지원금을 위와 같이 정산합니다.");Put(s1,"B13",group.S("finish")[..7].Replace("-",". ")+".");
            Put(s1,"B15",group.S("name")+"장",ref3+"C3&\"장\"");Put(s1,"C15",group.S("chair")+"  (서명)",ref3+"C4&\"  (서명)\"");
            Put(s3,"A"+(last+1),"※ 집행내역과 정산 금액, 관련 공문 및 증빙 순서를 원본과 대조해 주세요.");
            Write(path+"1.xml",s1);Write(path+"2.xml",s2);Write(path+"3.xml",s3);
        }
        return ms.ToArray();
    }
    public static int Count(byte[] data,string name){
        if(!name.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))return 1;
        using var part=PdfReader.Open(new MemoryStream(data),PdfDocumentOpenMode.Import);
        return part.PageCount;
    }
    public static int[] Selected(string range,int max){
        if(range.Length==0)return Enumerable.Range(0,max).ToArray();
        var selected=new SortedSet<int>();
        foreach(var token in range.Replace("~","-").Split(',')){
            var nums=token.Trim().Split('-');
            if(nums.Length>2||!int.TryParse(nums[0],out var a)||!int.TryParse(nums[^1],out var b)||a<1||b<a||b>max)
                throw new InvalidDataException("선택한 쪽 범위를 확인하세요.");
            for(int i=a;i<=b;i++)selected.Add(i-1);
        }
        return selected.ToArray();
    }
    public static byte[] Bundle(Store store,JsonNode p){
        var rows=p.A("rows");
        using var pdf=new PdfDocument();
        var font=new XFont("Malgun Gothic",9);var head=new XFont("Malgun Gothic",19,XFontStyleEx.Bold);
        bool official=p.S("layout")=="official";
        var added=new HashSet<string>();
        var index=Enumerable.Range(0,official?0:Math.Max(1,(rows.Count+20)/21)).Select(_=>pdf.AddPage()).ToList();
        var pages=new Dictionary<string,string>();int n=0;
        foreach(var row in rows){
            if(official){
                string code=row.S("no");
                var section=code.StartsWith("영수증 #")||code.StartsWith("이체내역서 #")?"영수증":
                    code switch{"등록부" or "도서수령부" or "물품수령부"=>code,"강사카드" or "교안"=>"강사서류",_=>""};
                if(section.Length>0&&row.A("files").Count>0&&added.Add(section)){
                    var cover=pdf.AddPage();
                    using var g=XGraphics.FromPdfPage(cover);
                    var box=new XRect(0,cover.Height.Point/2-75,cover.Width.Point,52);
                    g.DrawString("증빙서류",new XFont("Malgun Gothic",32,XFontStyleEx.Bold),XBrushes.DarkSlateGray,box,XStringFormats.Center);
                    box.Y+=64;g.DrawString("–   "+section+"   –",head,XBrushes.DarkGreen,box,XStringFormats.Center);
                }
            }
            var refs=new List<string>();
            foreach(var file in row.A("files")){
                string hash=file.S("hash"),key=hash+"|"+file.S("pages");
                if(!pages.ContainsKey(key)){
                    int first=pdf.PageCount+1;var b=store.Read(hash);using var ms=new MemoryStream(b);
                    try {
                        if(file.S("name").EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)){
                            using var part=PdfReader.Open(ms,PdfDocumentOpenMode.Import);
                            foreach(int i in Selected(file.S("pages"),part.PageCount))pdf.AddPage(part.Pages[i]);
                        }else{
                            using var img=XImage.FromStream(ms);var page=pdf.AddPage();
                            using var g=XGraphics.FromPdfPage(page);
                            double scale=Math.Min((page.Width.Point-48)/img.PixelWidth,(page.Height.Point-48)/img.PixelHeight);
                            g.DrawImage(img,24,24,img.PixelWidth*scale,img.PixelHeight*scale);
                        }
                    }catch(Exception){throw new InvalidDataException(file.S("name")+"을 병합하지 못했습니다. 암호 없는 PDF나 JPG·PNG로 다시 등록해 주세요.");}
                    pages[key]=first==pdf.PageCount?first.ToString():first+"~"+pdf.PageCount;
                }
                refs.Add(pages[key]);
            }
            if(official)continue;
            int idx=n/21;using var gfx=XGraphics.FromPdfPage(index[idx],XGraphicsPdfPageOptions.Append);
            if(n%21==0){
                gfx.DrawString("지출 증빙 목록   /   "+p.S("year")+"   "+p.S("state"),head,XBrushes.DarkSlateGray,38,62);
                gfx.DrawString("서식 4의 증빙 번호와 아래의 합본 쪽 번호로 자료를 찾을 수 있습니다.",font,XBrushes.DimGray,38,87);
            }
            int y=123+n%21*33;string title=row.S("name");
            while(gfx.MeasureString(title,font).Width>181)title=title[..^2]+"…";
            gfx.DrawString(row.S("no"),font,XBrushes.DarkGreen,38,y);gfx.DrawString(title,font,XBrushes.Black,141,y);
            gfx.DrawString(row.S("label"),font,XBrushes.Black,340,y);
            var spans=new List<(int first,int last)>();
            foreach(var reference in refs.Distinct().OrderBy(s=>int.Parse(s.Split('~')[0]))){
                var pair=reference.Split('~');int first=int.Parse(pair[0]),last=int.Parse(pair[^1]);
                if(spans.Count>0&&spans[^1].last+1==first)spans[^1]=(spans[^1].first,last);
                else spans.Add((first,last));
            }
            string range=refs.Count==0?"미등록":string.Join(", ",spans.Select(s=>s.first==s.last?s.first.ToString():s.first+"~"+s.last))+"쪽";
            if(gfx.MeasureString(range,font).Width>117)range=refs.First()+"쪽 등 "+refs.Count+"개";
            gfx.DrawString(range,font,refs.Count==0?XBrushes.Firebrick:XBrushes.DarkGreen,440,y);
            gfx.DrawLine(XPens.LightGray,38,y+9,555,y+9);n++;
        }
        if(pdf.PageCount==0)throw new InvalidDataException("합본에 들어갈 증빙이 없습니다.");
        using var output=new MemoryStream();pdf.Save(output,false);return output.ToArray();
    }
}
