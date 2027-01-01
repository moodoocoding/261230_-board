using System.Globalization;
using System.IO;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.RegularExpressions;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Windows.Data.Pdf;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace ResearchBoard;

// Use the local Windows OCR languages. All coordinates are fractions of the rendered width.
internal static class BankScanner {
    internal record Entry(string date,string time,string kind,long? amount,long? balance,string warning,string inferred,string image);
    internal record PageScan(int count,List<Entry> rows);
    record Word(double x,double y,double w,double h,string s) {
        public double center=>x+w/2;
    }
    sealed class Band {
        public List<Word> cells=new();
        public double y=>cells.Average(w=>w.y);
        public string Text(double left,double right)=>string.Concat(cells.Where(w=>w.center>=left&&w.center<right).OrderBy(w=>w.x).Select(w=>w.s));
        public string label=>Text(0,1);
    }

    static List<Band> Group(OcrResult result,int width) {
        var lines=new List<Band>();
        foreach(var w in result.Lines.SelectMany(l=>l.Words).Select(item=>{
            var b=item.BoundingRect;
            return new Word(b.X/width,(b.Y+b.Height/2)/width,b.Width/width,b.Height/width,item.Text.Replace(" ",""));
        }).OrderBy(w=>w.y)){
            var line=lines.LastOrDefault();
            if(line==null||w.y-line.y>Math.Clamp(w.h*.75,.006,.013)){
                line=new Band();lines.Add(line);
            }
            line.cells.Add(w);
        }
        return lines;
    }

    // Locate header phrases even where the OCR splits a word into multiple tokens.
    static double Center(Band header,string title){
        var words=header.cells.OrderBy(w=>w.x).ToList();
        for(int i=0;i<words.Count;i++){
            var text="";
            for(int j=i;j<words.Count&&text.Length<title.Length;j++){
                text+=words[j].s;
                if(text==title)return (words[i].x+words[j].x+words[j].w)/2;
            }
        }
        throw new InvalidDataException("거래내역서의 열 제목이 선명하지 않습니다. 똑바로 스캔한 원본을 선택하세요.");
    }
    static long? Money(string s){
        s=s.Replace("−","-").Replace("원","").Replace("₩","");
        if(!Regex.IsMatch(s,@"^[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$"))return null;
        return long.TryParse(s.Replace(",",""),NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long v)&&v is >=-9999999999 and <=9999999999?v:null;
    }
    static string Clip(byte[] pixels,int width,int height,double left,double right,double center,double half){
        int x=Math.Max(0,(int)(left*width)),y=Math.Max(0,(int)((center-half)*width));
        int w=Math.Min(width-x,(int)((right-left)*width)),h=Math.Min(height-y,(int)(2*half*width));
        if(w<=0||h<=0)return "";
        var grays=new byte[w*h];
        for(int j=0;j<h;j++)for(int k=0;k<w;k++){
            var pos=((y+j)*width+x+k)*4;
            grays[j*w+k]=(byte)((pixels[pos]+2*pixels[pos+1]+pixels[pos+2])/4);
        }
        var bmp=BitmapSource.Create(w,h,96,96,PixelFormats.Gray8,null,grays,w);
        var encoder=new PngBitmapEncoder();encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bmp));
        using var output=new MemoryStream();encoder.Save(output);
        return Convert.ToBase64String(output.ToArray());
    }
    // Re-read a single number without neighbouring table rules or the adjacent Korean text.
    static async Task<long?> IsolatedNumber(OcrEngine engine,byte[] page,int w,int h,double y,double a,double b){
        int x=(int)(w*a),top=(int)(w*(y-.014));
        int width=(int)(w*(b-a)),height=(int)(w*.028);
        if(x<0||top<0||x+width>w||top+height>h)return null;
        int stride=width+80;
        var buf=new byte[stride*(height+48)*4];Array.Fill(buf,(byte)255);
        for(int j=0;j<height;j++)
            Array.Copy(page,((top+j)*w+x)*4,buf,((24+j)*stride+40)*4,width*4);
        using var image=SoftwareBitmap.CreateCopyFromBuffer(buf.AsBuffer(),BitmapPixelFormat.Bgra8,stride,height+48,BitmapAlphaMode.Premultiplied);
        var plain=Money((await engine.RecognizeAsync(image)).Text.Replace(" ",""));
        if(plain!=null)return plain;
        // A larger, high-contrast crop can separate small comma marks from the digits.
        int scaled=stride*2;
        var big=new byte[scaled*2*(height+48)*4];
        for(int row=0;row<2*(height+48);row++)for(int col=0;col<scaled;col++){
            int dest=(row*scaled+col)*4;
            var v=(byte)Math.Clamp((buf[(row/2*stride+col/2)*4]-150)*2+150,0,255);
            big[dest]=big[dest+1]=big[dest+2]=v;big[dest+3]=255;
        }
        using var zoom=SoftwareBitmap.CreateCopyFromBuffer(big.AsBuffer(),BitmapPixelFormat.Bgra8,scaled,2*(height+48),BitmapAlphaMode.Premultiplied);
        return Money((await engine.RecognizeAsync(zoom)).Text.Replace(" ",""));
    }
    static async Task<SoftwareBitmap> Render(PdfPage page,int width){
        using var output=new InMemoryRandomAccessStream();
        await page.RenderToStreamAsync(output,new PdfPageRenderOptions{DestinationWidth=(uint)width});
        output.Seek(0);
        var decoder=await Windows.Graphics.Imaging.BitmapDecoder.CreateAsync(output);
        return await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8,BitmapAlphaMode.Premultiplied);
    }
    public static async Task<PageScan> Read(byte[] bytes,int index){
        var korean=OcrEngine.TryCreateFromLanguage(new Language("ko"));
        if(korean==null)throw new InvalidDataException("Windows 한국어 문자 인식 기능이 필요합니다. Windows 언어 설정에서 한국어의 광학 문자 인식을 설치하거나 거래표를 붙여 넣으세요.");
        var english=OcrEngine.TryCreateFromLanguage(new Language("en"));
        using var stream=new MemoryStream(bytes,false).AsRandomAccessStream();
        var pdf=await PdfDocument.LoadFromStreamAsync(stream);
        if(pdf.IsPasswordProtected||index<0||index>=pdf.PageCount)throw new InvalidDataException("열 수 없는 PDF입니다. 잠금이 없는 통장 거래내역서를 선택하세요.");
        using var page=pdf.GetPage((uint)index);
        double ratio=page.Size.Height/page.Size.Width;
        if(!double.IsFinite(ratio)||ratio<.4||ratio>3)throw new InvalidDataException("쪽 크기를 확인하세요. 세로 방향 거래내역서를 사용하세요.");
        int width=(int)Math.Min(2000,OcrEngine.MaxImageDimension/Math.Max(1,ratio));
        using var bitmap=await Render(page,width);
        var lines=Group(await korean.RecognizeAsync(bitmap),width);
        var header=lines.FirstOrDefault(l=>l.label.Contains("거래일시")&&l.label.Contains("구분")&&l.label.Contains("거래금액")&&l.label.Contains("잔액"));
        if(header==null)throw new InvalidDataException("‘거래일시 · 구분 · 거래금액 · 거래 후 잔액’ 표를 찾지 못했습니다. 표 제목과 스캔 방향을 확인하세요.");
        double dateX=Center(header,"거래일시"),kindX=Center(header,"구분"),priceX=Center(header,"거래금액");
        double balX=Center(header,header.label.Contains("거래후잔액")?"거래후잔액":"잔액");
        if(!(dateX<kindX&&kindX<priceX&&priceX<balX))throw new InvalidDataException("지원하지 않는 거래내역서 열 순서입니다.");
        double gap=kindX-dateX;
        double left=Math.Max(0,dateX-.83*gap),c1=kindX-.28*gap,c2=(kindX+priceX)/2,c3=(priceX+balX)/2,right=Math.Min(1,balX+(balX-priceX)*.56);
        var bands=lines.Where(l=>l.y>header.y+.012).Where(l=>{
            var stamp=l.Text(left,c1);
            return l.Text(c1,c2) is "출금" or "입금" ||
                Regex.IsMatch(stamp,@"^(?:19|20)\d\d")&&stamp.Count(char.IsAsciiDigit)>=8&&
                (stamp.Contains(':')||l.Text(c2,right).Any(char.IsAsciiDigit)) ||
                Money(l.Text(c2,c3))!=null&&Money(l.Text(c3,right))!=null;
        }).ToList();
        if(bands.Count==0||bands.Count>100)throw new InvalidDataException("거래 행을 구분하지 못했습니다. 선명한 원본이나 거래표를 사용하세요.");
        var pixels=new byte[width*bitmap.PixelHeight*4];bitmap.CopyToBuffer(pixels.AsBuffer());
        var numbers=new List<Band>();
        if(english!=null){
            int otherWidth=(int)Math.Min(2350,OcrEngine.MaxImageDimension/Math.Max(1,ratio));
            using var second=await Render(page,otherWidth);
            numbers=Group(await english.RecognizeAsync(second),otherWidth);
        }
        var entries=new List<Entry>();
        for(int i=0;i<bands.Count;i++){
            var band=bands[i];var other=numbers.MinBy(l=>Math.Abs(l.y-band.y));
            if(other!=null&&Math.Abs(other.y-band.y)>.009)other=null;
            var warnings=new List<string>();var inferred=new List<string>();
            var stamp=string.Concat(band.Text(left,c1).Where(char.IsAsciiDigit));
            string date="",time="";
            if(stamp.Length>=8&&DateTime.TryParseExact(stamp[..8],"yyyyMMdd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var day))
                date=day.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
            if(stamp.Length==14&&TimeOnly.TryParseExact(stamp[8..],"HHmmss",CultureInfo.InvariantCulture,DateTimeStyles.None,out var hour))
                time=hour.ToString("HH:mm:ss",CultureInfo.InvariantCulture);
            if(date==""||time=="")warnings.Add("거래일시");
            var kind=band.Text(c1,c2);
            if(kind is not ("출금" or "입금")){kind="";warnings.Add("입출금 구분");}
            async Task<long?> Number(double a,double b,string field){
                var first=Money(band.Text(a,b));
                var second=Money(other?.Text(a,b)??"");
                if(first==null&&second==null)second=await IsolatedNumber(english??korean,pixels,width,bitmap.PixelHeight,band.y,a,b);
                // OCR can fuse a digit and following thousands separator into a Korean glyph.
                // Never trust this candidate until the neighbouring balances validate it.
                if(first==null&&second==null&&band.Text(a,b).Contains('기')){
                    var candidate=Money(band.Text(a,b).Replace("기","2,"));
                    if(candidate!=null){inferred.Add(field);return candidate;}
                }
                if(first==null&&second==null||first!=null&&second!=null&&first!=second)warnings.Add(field);
                return first??second;
            }
            var amount=await Number(c2,c3,"금액");
            var balance=await Number(c3,right,"잔액");
            if(amount==0||amount<0&&kind=="입금")warnings.Add("금액 부호");
            var half=Math.Min(.019,Math.Max(.009,band.cells.Max(w=>w.h)*.95));
            var image=Clip(pixels,width,bitmap.PixelHeight,left,right,band.y,half);
            entries.Add(new Entry(date,time,kind,amount==null?null:Math.Abs(amount.Value),balance,string.Join(" · ",warnings),string.Join(" · ",inferred),image));
        }
        return new PageScan((int)pdf.PageCount,entries);
    }
}
