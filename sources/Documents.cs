using System.IO.Compression;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace ResearchBoard;

sealed partial class BoardWindow {
    byte[] Archive(JsonNode data) {
        string label=data.S("state");
        var notes=data.A("review").Select(x=>x.ToString()).ToList();
        if(label=="제출준비용" && notes.Count!=0)throw new InvalidDataException("확인할 자료가 남았습니다.");
        using var output=new MemoryStream();
        using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true,Encoding.UTF8)){
            void Add(string name,byte[] content){
                using var target=zip.CreateEntry(name,CompressionLevel.Fastest).Open();
                target.Write(content);
            }
            Add("01_운영결과보고서_내부용.docx",WordReport.Make(data["report"],store));
            Add("02_정산보고서_"+label+".xlsx",Reports.Ledger(data["ledger"]));
            Add("03_증빙자료_비공개_"+label+".pdf",Reports.Bundle(store,data["bundle"]));
            var header=label+" · 비공개 자료입니다. 서명·인원·금액·포함 자료를 확인한 후 필요한 파일만 제출하세요.\r\n";
            Add("00_확인사항.txt",Encoding.UTF8.GetBytes("\uFEFF"+header+string.Join("\r\n",notes)));
        }
        return output.ToArray();
    }

    // Supply just one document to a separate viewer. No launch of a file handler or persistent copy.
    async Task<bool> Preview(JsonNode file){
        string mime=Path.GetExtension(file.S("name")).ToLowerInvariant() switch {
            ".pdf"=>"application/pdf",".png"=>"image/png",".jpg" or ".jpeg"=>"image/jpeg",".bmp"=>"image/bmp",
            _=>throw new InvalidDataException("PDF와 이미지 파일만 미리 볼 수 있습니다.")};
        var bytes=store.Read(file.S("hash"));
        string url="https://board-preview.invalid/"+Guid.NewGuid().ToString("N")+(mime=="application/pdf"?".pdf":".img");
        using var viewer=new WebView2();
        var window=new Window{Owner=this,Title="미리보기 · "+FileName(file.S("name")),Width=Math.Min(980,Width-32),Height=Math.Min(850,Height-24),
            Content=viewer,WindowStartupLocation=WindowStartupLocation.CenterOwner,ShowInTaskbar=false};
        if(test){window.ShowActivated=false;window.WindowStartupLocation=WindowStartupLocation.Manual;window.Left=window.Top=-5000;}
        var closed=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        window.Closed+=(_,_)=>closed.TrySetResult(true);
        window.PreviewKeyDown+=(_,e)=>{if(e.Key==System.Windows.Input.Key.Escape)window.Close();};
        try{
            IsEnabled=false;
            window.Show();
            var environment=browser.CoreWebView2.Environment;
            await viewer.EnsureCoreWebView2Async(environment);
            if(closed.Task.IsCompleted)return false;
            var web=viewer.CoreWebView2;
            web.Settings.IsWebMessageEnabled=false;
            web.Settings.AreDevToolsEnabled=false;
            web.Settings.AreHostObjectsAllowed=false;
            web.Settings.AreDefaultContextMenusEnabled=false;
            web.Settings.IsScriptEnabled=false;
            web.NewWindowRequested+=(_,e)=>e.Handled=true;
            web.DownloadStarting+=(_,e)=>e.Cancel=true;
            web.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            web.NavigationStarting+=(_,e)=>e.Cancel=e.Uri.Split('#')[0]!=url;
            web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            bool served=false;
            web.WebResourceRequested+=(_,e)=>{
                if(e.Request.Uri.Split('#')[0]!=url){
                    e.Response=environment.CreateWebResourceResponse(null,404,"Not Found","");return;
                }
                e.Response=environment.CreateWebResourceResponse(new MemoryStream(bytes,false),200,"OK",
                    "Content-Type: "+mime+"\r\nCache-Control: no-store\r\nContent-Disposition: inline\r\nX-Content-Type-Options: nosniff\r\n");
                served=true;
            };
            var ready=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            web.NavigationCompleted+=(_,e)=>ready.TrySetResult(e.IsSuccess&&served);
            web.Navigate(url);
            var first=await Task.WhenAny(ready.Task,closed.Task,Task.Delay(15000));
            if(first==closed.Task)return false;
            if(first!=ready.Task||!ready.Task.Result)throw new IOException("자료를 표시하지 못했습니다. 원본 열기를 사용해 주세요.");
            if(!test)await closed.Task;
            return true;
        }finally{
            if(!closed.Task.IsCompleted)window.Close();
            IsEnabled=true;
            if(!test)Activate();
        }
    }
}

