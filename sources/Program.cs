using System.Reflection;
using System.Windows;
using System.Diagnostics;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using System.Threading;

namespace ResearchBoard;
static class Program {
    public static byte[] Asset(string name){
        using var input=Assembly.GetExecutingAssembly().GetManifestResourceStream(name)??throw new FileNotFoundException(name);
        using var ms=new MemoryStream();input.CopyTo(ms);return ms.ToArray();
    }
    public static string Text(string name)=>Encoding.UTF8.GetString(Asset(name));
    [STAThread]
    public static int Main(string[] args) {
        bool test=args.Contains("--self-test");
        string root=test?Path.Combine(Path.GetTempPath(),"BoardQA-"+Guid.NewGuid().ToString("N")):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ResearchBoard");
        using var gate=new Mutex(true,@"Local\ResearchBoard.WPF."+(test?Guid.NewGuid().ToString():"app"),out var owner);
        if(!owner){MessageBox.Show("연구회 보드가 이미 실행 중입니다. 작업 표시줄에서 열어 주세요.","연구회 보드");return 0;}
        try{
            var app=new Application();
            using var store=new Store(root);
            var window=new BoardWindow(store,test);
            return app.Run(window);
        }catch(Exception e){
            if(test)File.WriteAllText("board-test.log",e.ToString());
            else MessageBox.Show("시작할 수 없습니다. Microsoft Edge WebView2 Runtime과 사용자 폴더 권한을 확인해 주세요.\n"+e.Message,"연구회 보드");
            return 1;
        }
    }
}
sealed partial class BoardWindow:Window {
    readonly WebView2 browser=new();
    readonly Store store;
    readonly bool test;
    bool busy,ready;int requests;
    public BoardWindow(Store storage,bool selfTest){
        store=storage;test=selfTest;Title="연구회 보드";WindowStartupLocation=WindowStartupLocation.CenterScreen;
        Width=Math.Min(1440,SystemParameters.WorkArea.Width);Height=Math.Min(940,SystemParameters.WorkArea.Height);
        MinHeight=480;MinWidth=720;Content=browser;
        using var iconStream=new MemoryStream(Program.Asset("board.ico"),false);
        Icon=System.Windows.Media.Imaging.BitmapFrame.Create(iconStream,
            System.Windows.Media.Imaging.BitmapCreateOptions.PreservePixelFormat,
            System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
        if(test){ShowInTaskbar=false;ShowActivated=false;Left=-3000;Top=-3000;WindowStartupLocation=WindowStartupLocation.Manual;}
        Loaded+=LoadUI;
        Closing+=(_,e)=>{
            if(busy){e.Cancel=true;return;}
            try{store.Snapshot();}
            catch(Exception ex){if(!test)MessageBox.Show("기록은 저장했지만 자동 백업을 만들지 못했습니다.\n"+ex.Message,Title);}
        };
        Closed+=(_,_)=>browser.Dispose();
    }
    void FinishTest(string result,int status){
        File.WriteAllText("board-test.log",store.Root+"\n"+result);
        busy=false;Application.Current.Shutdown(status);
    }
    async void LoadUI(object sender,RoutedEventArgs args){
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(store.Root,"WebView"));
            await browser.EnsureCoreWebView2Async(env);
            var c=browser.CoreWebView2;
            c.Settings.AreDevToolsEnabled=false;c.Settings.AreDefaultContextMenusEnabled=false;
            c.Settings.IsStatusBarEnabled=false;c.Settings.AreBrowserAcceleratorKeysEnabled=false;
            c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
            c.Settings.IsSwipeNavigationEnabled=false;c.Settings.AreHostObjectsAllowed=false;
            c.NewWindowRequested+=(_,e)=>e.Handled=true;
            c.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            c.NavigationStarting+=(_,e)=>{if(ready||!e.Uri.StartsWith("data:text/html")&&e.Uri!="about:blank")e.Cancel=true;};
            c.WebMessageReceived+=Receive;
            c.NavigationCompleted+=(_,e)=>{if(e.IsSuccess)ready=true;else if(test)FinishTest("navigation "+e.WebErrorStatus,3);};
            var html=Program.Text("shell.html")
                .Replace("<!--STYLE-->",Program.Text("style.css"))
                .Replace("<!--APP-->",Program.Text("icons.js")+"\n"+Program.Text("app.js")+"\n"+Program.Text("intake.js")+"\n"+Program.Text("finance.js")+"\n"+Program.Text("closing.js")+"\n"+Program.Text("operations.js")+"\n"+Program.Text("bank.js")+"\n"+(test?Program.Text("exercise.js"):""));
            c.NavigateToString(html);
            if(test){
                await Task.Delay(120000);
                if(IsLoaded)FinishTest("timeout",2);
            }
        }catch(Exception e){
            if(test)FinishTest(e.ToString(),1);
            else {MessageBox.Show("화면을 열 수 없습니다. WebView2 Runtime 설치 상태를 확인해 주세요.\n"+e.Message,Title);Close();}
        }
    }
    static string FileName(string name) {
        var invalid=Path.GetInvalidFileNameChars();
        var result=new string(name.Select(c=>invalid.Contains(c)?'_':c).ToArray()).Trim(' ','.');
        return result.Length>120?result[..120]:result;
    }
    string Choose(string name,string extension){
        var dlg=new SaveFileDialog{FileName=FileName(name),Filter=$"{extension.ToUpperInvariant()} 파일|*.{extension}",DefaultExt="."+extension,AddExtension=true,OverwritePrompt=true};
        return dlg.ShowDialog(this)==true?dlg.FileName:null;
    }
    static void WriteFile(string path,byte[] bytes){
        if(path==null)return;
        var tmp=path+"."+Guid.NewGuid().ToString("N")+".part";
        try{File.WriteAllBytes(tmp,bytes);File.Move(tmp,path,true);}finally{File.Delete(tmp);}
    }
    object Dispatch(string op,JsonNode p) {
        switch(op){
            case "load":{
                var saved=store.Load();
                if(saved?.N("schema")==1)store.Snapshot("before-v2");
                return saved;
            }
            case "reportPhotos":return TableReader.ReadPhotos(store.Read(p.S("hash")),store);
            case "pages":return Reports.Count(store.Read(p.S("hash")),p.S("name"));
            case "save":store.Save(p);return true;
            case "snapshot":store.Snapshot("milestone");return true;
            case "resetAll":{
                if(p.S("phrase")!="전체 초기화")throw new InvalidOperationException("확인 문구를 다시 입력하세요.");
                if(!test&&MessageBox.Show(this,"모든 연도와 작성 중인 설정을 초기화할까요?\n시작 전 복원용 백업을 남깁니다. 원본 파일과 기존 백업은 보존됩니다.",Title,MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)!=MessageBoxResult.Yes)return null;
                return store.ResetAll();
            }
            case "pick":{
                var dlg=new OpenFileDialog{Title=p.S("kind")=="bank"?"대조할 거래내역서 PDF 선택":"보관할 첨부 파일 선택",Multiselect=true,
                    Filter=p.S("kind")=="bank"?"통장 거래내역서|*.pdf":p.S("kind")=="table"?"한글·엑셀 표|*.hwp;*.hwpx;*.xls;*.xlsx":p.S("kind")=="proof"?"증빙 자료|*.pdf;*.jpg;*.jpeg;*.png;*.bmp":"업무 자료|*.hwpx;*.hwp;*.pdf;*.doc;*.docx;*.xls;*.xlsx;*.ppt;*.pptx;*.csv;*.txt;*.zip;*.png;*.jpg;*.jpeg;*.bmp;*.webp;*.mp4;*.html|모든 파일|*.*"};
                return dlg.ShowDialog(this)==true?store.Import(dlg.FileNames):Array.Empty<object>();
            }
            case "file":{
                var name=FileName(p.S("name"));string ext=Path.GetExtension(name).TrimStart('.').ToLowerInvariant();
                if(ext.Length==0||ext.Any(c=>!char.IsLetterOrDigit(c)))ext="bin";
                var bytes=store.Read(p.S("hash"));
                if(p.S("mode")=="open"&&new[]{"pdf","png","jpg","jpeg","bmp","webp","hwpx","hwp","docx","xlsx","pptx","txt"}.Contains(ext)){
                    var dir=Directory.CreateDirectory(Path.Combine(store.Root,"열람",Guid.NewGuid().ToString("N"))).FullName;
                    var path=Path.Combine(dir,name);WriteFile(path,bytes);File.SetAttributes(path,FileAttributes.ReadOnly);
                    Process.Start(new ProcessStartInfo(path){UseShellExecute=true});return true;
                }
                var dest=Choose(name,ext);if(dest==null)return false;WriteFile(dest,bytes);return true;
            }
            case "folder":Process.Start(new ProcessStartInfo(store.Root){UseShellExecute=true});return true;
            case "backup":{
                var path=Choose("연구회보드_"+DateTime.Now.ToString("yyyyMMdd_HHmm"),"rbb");
                if(path==null)return false;
                store.Backup(path,p.S("pass"));return true;
            }
            case "restore":{
                var dlg=new OpenFileDialog{Title="복원할 전체 백업 선택",Filter="연구회 백업|*.rbb;*.sqlite"};
                if(dlg.ShowDialog(this)!=true||dlg.FileName.Equals(store.PathDb,StringComparison.OrdinalIgnoreCase))return false;
                if(MessageBox.Show(this,"모든 연도의 현재 기록을 먼저 백업한 뒤 선택한 백업으로 전체 교체합니다. 계속할까요?",Title,MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)!=MessageBoxResult.Yes)return false;
                try{return store.Restore(dlg.FileName,p.S("pass"));}
                catch(Exception ex){throw new Exception("복원하지 못했습니다. 백업 파일과 암호를 확인해 주세요.\n"+ex.Message);}
            }
            case "export":{
                var kind=p.S("kind");
                var ext=kind switch {"package"=>"zip","word"=>"docx","ledger"=>"xlsx","bundle"=>"pdf","csv"=>"csv",_=>"html"};
                var path=test?Path.Combine(store.Root,FileName(p.S("name"))+"."+ext):Choose(p.S("name"),ext);if(path==null)return false;
                var content=kind switch{
                    "package"=>Archive(p),
                    "word"=>WordReport.Make(p,store),
                    "ledger"=>Reports.Ledger(p),
                    "bundle"=>Reports.Bundle(store,p),
                    _=>Encoding.UTF8.GetBytes("\uFEFF"+p.S("body"))};
                WriteFile(path,content);return true;
            }
            case "test" when test: return Exercise.Run(store,p);
            default:throw new InvalidOperationException("지원하지 않는 작업입니다.");
        }
    }
    async Task<bool> PrintReport(JsonNode p){
        string dest=test?Path.Combine(store.Root,(p.S("name")=="내부"||p["privateDraft"]?.GetValue<bool>()==true)?"internal.pdf":"public.pdf"):Choose(p.S("name"),"pdf");
        if(dest==null)return false;
        var env=browser.CoreWebView2.Environment;
        var controller=await env.CreateCoreWebView2ControllerAsync(new System.Windows.Interop.WindowInteropHelper(this).Handle);
        try{
            controller.IsVisible=false;
            var print=controller.CoreWebView2;
            print.Settings.IsScriptEnabled=false;
            var loaded=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            print.NavigationCompleted+=(_,args)=>loaded.TrySetResult(args.IsSuccess);
            string body=p.S("body");
            if(p["includePhotos"]?.GetValue<bool>()==true&&p.A("photos").Count>0){
                var media=new Dictionary<string,string>();
                body=System.Text.RegularExpressions.Regex.Replace(body,"<div data-art=\"([0-9,]+)\"></div>",match=>{
                    var pictures=new StringBuilder();
                    foreach(var pair in match.Groups[1].Value.Split(',').Chunk(2)){
                        pictures.Append("<div class='photos'>");
                        foreach(var index in pair){
                            var item=p.A("photos")[int.Parse(index)];
                            var url="https://media.invalid/photo/"+media.Count;
                            media.Add(url,item.S("hash"));
                            pictures.Append($"<figure><img src='{url}'><figcaption>{System.Net.WebUtility.HtmlEncode(item.S("label"))}</figcaption></figure>");
                        }
                        pictures.Append("</div>");
                    }
                    return pictures.ToString();
                });
                if(media.Count!=p.A("photos").Count)throw new InvalidDataException("사진 연결을 확인하세요.");
                print.AddWebResourceRequestedFilter("https://media.invalid/*",CoreWebView2WebResourceContext.Image);
                print.WebResourceRequested+=(sender,e)=>{
                    if(media.TryGetValue(e.Request.Uri,out var hash)){
                        try{var bytes=WordReport.Photo(store,hash,out _,out _);
                            e.Response=env.CreateWebResourceResponse(new MemoryStream(bytes),200,"OK","Content-Type: image/jpeg\r\nCache-Control: no-store");}
                        catch{e.Response=env.CreateWebResourceResponse(null,404,"Missing","");}
                    }else e.Response=env.CreateWebResourceResponse(null,404,"Missing","");
                };
            }
            print.NavigateToString("<!doctype html><meta charset='utf-8'><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';style-src 'unsafe-inline';img-src https://media.invalid\">"+body.Replace("<!doctype html>",""));
            if(!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(20)))throw new InvalidDataException("인쇄 화면 준비 실패");
            if(p.A("photos").Count>0&&await print.ExecuteScriptAsync("Array.from(document.images).every(x=>x.complete && x.naturalWidth>0)")!="true")throw new InvalidDataException("일부 사진을 불러오지 못했습니다. 사진 선택을 확인하세요.");
            var settings=env.CreatePrintSettings();
            settings.PageHeight=297.0/25.4;settings.PageWidth=210.0/25.4;
            settings.ShouldPrintBackgrounds=true;settings.ShouldPrintHeaderAndFooter=false;
            using var doc=await print.PrintToPdfStreamAsync(settings);
            using var ms=new MemoryStream();await doc.CopyToAsync(ms);
            if(ms.Length<100)throw new InvalidDataException("PDF 생성 실패");
            WriteFile(dest,ms.ToArray());return true;
        }finally{controller.Close();}
    }
    async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
        var msg=JsonNode.Parse(e.WebMessageAsJson);long id=msg.N("id");string op=msg.S("op");
        if(test&&op=="finish"){FinishTest(msg.S("result"),(int)msg.N("code"));return;}
        try{
            requests++;busy=true;
            object value;
            if(op=="scanBank"){
                var p=msg["data"];
                var bytes=store.Read(p.S("hash"));
                try{
                    value=await Task.Run(()=>BankScanner.Read(bytes,checked((int)p.N("page")))).WaitAsync(TimeSpan.FromSeconds(60));
                }catch(TimeoutException){throw new InvalidDataException("PDF 판독 시간이 길어졌습니다. 파일을 나누거나 거래표를 붙여 넣으세요.");}
                catch(InvalidDataException){throw;}
                catch(Exception){throw new InvalidDataException("PDF를 읽지 못했습니다. 암호, 파일 손상, 스캔 방향 및 Windows 문자 인식 설정을 확인하세요.");}
            }else if(op=="parse"){
                var p=msg["data"];var bytes=store.Read(p.S("hash"));
                try{value=await Task.Run(()=>TableReader.Parse(bytes,p.S("name"))).WaitAsync(TimeSpan.FromSeconds(20));}
                catch(Exception ex){throw new InvalidDataException(ex is InvalidDataException?ex.Message:"한글·엑셀 표를 읽지 못했습니다. 암호를 해제한 사본을 선택하거나 표를 붙여 넣으세요.");}
            }else if(op=="preview")value=await Preview(msg["data"]);
            else value=op=="pdf"?await PrintReport(msg["data"]):Dispatch(op,msg["data"]);
            browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new {id,value}));
        }catch(Exception ex){
            browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new {id,error=ex.Message}));
        }finally{busy=--requests>0;}
    }
}
