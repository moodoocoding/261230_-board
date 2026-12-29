using System.IO.Compression;
using System.Xml.Linq;

namespace ResearchBoard;
static class WordReport {
    static readonly XNamespace w="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    static XElement Paragraph(string content,int size=22,bool bold=false,bool start=false){
        var p=new XElement(w+"p",new XElement(w+"pPr",
            start?new XElement(w+"pageBreakBefore"):null,
            new XElement(w+"spacing",new XAttribute(w+"after",size<=19?35:68),new XAttribute(w+"line",size<=19?258:304))));
        var run=new XElement(w+"r",new XElement(w+"rPr",
            new XElement(w+"rFonts",new XAttribute(w+"ascii","Malgun Gothic"),new XAttribute(w+"eastAsia","맑은 고딕")),
            bold?new XElement(w+"b"):null,new XElement(w+"color",new XAttribute(w+"val",bold?"135F4B":"18241E")),
            new XElement(w+"sz",new XAttribute(w+"val",size))));
        foreach(var text in content.Replace("\r","").Split('\n')){
            if(run.Elements(w+"t").Any())run.Add(new XElement(w+"br"));
            run.Add(new XElement(w+"t",new XAttribute(XNamespace.Xml+"space","preserve"),text));
        }
        p.Add(run);return p;
    }
    static XElement Drawing(int id,long width,long height,bool compact){
        var cx=2_850_000L;var cy=cx*height/width;
        long limit=compact?1_080_000:1_440_000;
        if(cy>limit){cy=limit;cx=cy*width/height;}
        return XElement.Parse($"""
        <w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:r><w:drawing><wp:inline><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{id}" name="활동 사진 {id}"/>
        <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{id}" name="사진 {id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="photo{id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
        """);
    }
    public static byte[] Photo(Store store,string hash,out int width,out int height){
        using var original=new MemoryStream(store.Read(hash));
        var image=new System.Windows.Media.Imaging.BitmapImage();
        image.BeginInit();image.CacheOption=System.Windows.Media.Imaging.BitmapCacheOption.OnLoad;image.DecodePixelWidth=1300;image.StreamSource=original;image.EndInit();
        width=image.PixelWidth;height=image.PixelHeight;
        var encoder=new System.Windows.Media.Imaging.JpegBitmapEncoder{QualityLevel=88};
        encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(image));
        using var compact=new MemoryStream();encoder.Save(compact);return compact.ToArray();
    }
    public static byte[] Make(JsonNode payload,Store store){
        var body=new XElement(w+"body");
        var photos=new List<byte[]>();
        var used=new HashSet<int>();
        XElement PictureGrid(IEnumerable<int> ids){
            var table=new XElement(w+"tbl",new XElement(w+"tblPr",new XElement(w+"tblW",new XAttribute(w+"w",5000),new XAttribute(w+"type","pct"))),
              new XElement(w+"tblGrid",Enumerable.Range(0,2).Select(_=>new XElement(w+"gridCol",new XAttribute(w+"w",4700)))));
            var parts=ids.ToArray();
            foreach(var pair in parts.Chunk(2)){
                var row=new XElement(w+"tr",new XElement(w+"trPr",new XElement(w+"cantSplit")));
                foreach(int n in pair){
                    var photo=payload.A("photos")[n];used.Add(n);
                    photos.Add(Photo(store,photo.S("hash"),out var width,out var height));
                    var cell=new XElement(w+"tc",new XElement(w+"tcPr",new XElement(w+"tcW",new XAttribute(w+"type","dxa"),new XAttribute(w+"w",4700))),Drawing(photos.Count,width,height,parts.Length>4),Paragraph(photo.S("label"),18));
                    row.Add(cell);
                }
                if(pair.Length==1)row.Add(new XElement(w+"tc",Paragraph("")));
                table.Add(row);
            }
            return table;
        }
        foreach(var node in payload.A("model")){
            if(node.S("art")!=""){body.Add(PictureGrid(node.S("art").Split(',').Select(int.Parse)));continue;}
            var title=node.S("text");
            if(node.S("tag")!="TABLE"){
                var size=node.S("tag") switch {"H1"=>30,"H2"=>25,"H3"=>23,_=>20};
                body.Add(Paragraph(title,size,size>20,node["start"]?.GetValue<bool>()==true||size==25&&title.Length>1&&title[0] is '4' or '5'&&title[1]=='.'));
                continue;
            }
            var rows=node.A("rows");if(rows.Count==0)continue;
            var borders=new XElement(w+"tblBorders",new[]{"top","bottom","left","right","insideH","insideV"}.Select(k=>new XElement(w+k,new XAttribute(w+"val","single"),new XAttribute(w+"sz","5"),new XAttribute(w+"color","A5BDB4"))));
            int columns=rows[0].AsArray().Count;
            int[] widths=rows[0][0]?.ToString()=="날짜(기간)"?[1140,1590,4700,1050,1010]:Enumerable.Repeat(9500/columns,columns).ToArray();
            var t=new XElement(w+"tbl",new XElement(w+"tblPr",new XElement(w+"tblW",new XAttribute(w+"w",5000),new XAttribute(w+"type","pct")),borders),
                new XElement(w+"tblGrid",widths.Select(n=>new XElement(w+"gridCol",new XAttribute(w+"w",n)))));
            foreach(var line in rows){
                var header=line==rows[0];var tr=new XElement(w+"tr");if(header)tr.Add(new XElement(w+"trPr",new XElement(w+"tblHeader")));
                for(int i=0;i<columns;i++)tr.Add(new XElement(w+"tc",new XElement(w+"tcPr",new XElement(w+"tcW",new XAttribute(w+"type","dxa"),new XAttribute(w+"w",widths[i])),header?new XElement(w+"shd",new XAttribute(w+"fill","E3F2EB")):null),Paragraph(line[i]?.ToString()??"",18,header)));
                t.Add(tr);
            }
            body.Add(t);
        }
        if(used.Count<payload.A("photos").Count)body.Add(PictureGrid(Enumerable.Range(0,payload.A("photos").Count).Where(n=>!used.Contains(n))));
        body.Add(new XElement(w+"sectPr",new XElement(w+"pgSz",new XAttribute(w+"w",11906),new XAttribute(w+"h",16838)),new XElement(w+"pgMar",new[]{"left","top","right","bottom"}.Select(k=>new XAttribute(w+k,1134)))));
        using var ms=new MemoryStream();
        using(var archive=new ZipArchive(ms,ZipArchiveMode.Create,true)){
            void Put(string path,string content){using var entry=archive.CreateEntry(path).Open();entry.Write(Encoding.UTF8.GetBytes(content));}
            Put("[Content_Types].xml","""<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>""");
            Put("_rels/.rels","""<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>""");
            if(photos.Count>0){
                XNamespace rel="http://schemas.openxmlformats.org/package/2006/relationships";
                var relations=new XElement(rel+"Relationships");
                for(int i=1;i<=photos.Count;i++){
                    string path="media/image"+i+".jpg";
                    using var photo=archive.CreateEntry("word/"+path).Open();photo.Write(photos[i-1]);
                    relations.Add(new XElement(rel+"Relationship",new XAttribute("Id","photo"+i),new XAttribute("Type","http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"),new XAttribute("Target",path)));
                }
                Put("word/_rels/document.xml.rels",relations.ToString());
            }
            Put("word/document.xml",new XElement(w+"document",new XAttribute(XNamespace.Xmlns+"w",w),body).ToString(SaveOptions.DisableFormatting));
        }
        return ms.ToArray();
    }
}
