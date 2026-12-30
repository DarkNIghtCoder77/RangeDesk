"""Loopback-only browser test. Pass a short, locally generated silent test MP4."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys

media=Path(sys.argv[1]).read_bytes()
PAGE="""<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">
<style>
body{font:16px system-ui;margin:32px 20px;color:#12213a}
p{line-height:1.5;color:#40526a}
button{border:none;padding:16px;border-radius:15px;background:#1352ea;color:white;font-size:17px;width:100%}
video{margin-top:24px;width:100%;border-radius:18px;background:#132538}
small{font-weight:bold;color:#124ccf}
</style>
<small>RANGEDESK &nbsp; / &nbsp; LOCAL TEST</small>
<h2>JavaScript video player</h2>
<p id="info">The page has no video link. Play requests a file and creates a temporary browser URL.</p>
<button id="play">Play test video</button>
<video muted loop playsinline controls></video>
<script>
const v=document.querySelector('video');
document.querySelector('#play').onclick=async function(){
 if(location.pathname==='/stream'){
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  setInterval(()=>{ctx.fillStyle='hsl('+Date.now()/18%360+' 62% 51%)';ctx.fillRect(0,0,300,150)},50);
  v.srcObject=canvas.captureStream(20);
  document.querySelector('#info').textContent='Live canvas stream. No video file is served.';
 }else{
  let response=await fetch('/make',{method:'POST'});
  const media=await fetch(await response.text());
  v.src=URL.createObjectURL(await media.blob());
  document.querySelector('#info').textContent='Playing from a blob URL. The original file was requested by JavaScript.';
 }
 v.play();
};
</script>"""

class Handler(BaseHTTPRequestHandler):
    def answer(self,mime,data):
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if self.path=='/make':
            self.answer("text/plain",b"/motion-study.mp4")
        else:
            self.send_error(404)
    def do_GET(self):
        if self.path in ('/','/stream'):
            self.answer("text/html",PAGE.encode())
        elif self.path=='/motion-study.mp4':
            self.answer("video/mp4",media)
        else:
            self.send_error(404)

ThreadingHTTPServer(("127.0.0.1",17866),Handler).serve_forever()
