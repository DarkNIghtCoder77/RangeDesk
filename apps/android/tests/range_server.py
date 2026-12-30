"""Local-only fixture for Android WebView redirects, range integrity and restart tests."""
import hashlib
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BLOCK=bytes(range(256))*64
SIZE=64*1024*1024+57

class TestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/':
            html=b"""<meta name="viewport" content="width=device-width"><h2>RangeDesk download test</h2><button style="font-size:20px" onclick="location.href='/redirect'">Download test archive</button>"""
            self.send_response(200)
            self.send_header('Content-Type','text/html')
            self.end_headers()
            self.wfile.write(html)
            return
        if self.path == '/redirect':
            self.send_response(302)
            self.send_header("Location","/Range-test.bin")
            self.end_headers()
            return
        if self.path != '/Range-test.bin':
            self.send_error(404)
            return
        r=self.headers.get("Range","")
        m=re.fullmatch(r'bytes=(\d+)-(\d*)',r)
        a,b=(int(m[1]),int(m[2] or SIZE-1)) if m else (0,SIZE-1)
        print('GET', a,b,flush=True)
        self.send_response(206 if m else 200)
        if m:
            self.send_header("Content-Range",f"bytes {a}-{b}/{SIZE}")
        self.send_header("Content-Disposition",'attachment; filename="Range-test.bin"')
        self.send_header("ETag",'"range-test-v1"')
        self.send_header("Content-Type","application/octet-stream")
        self.send_header("Content-Length",str(b+1-a))
        self.end_headers()
        try:
            while a<=b:
                n=min(len(BLOCK),b+1-a)
                self.wfile.write((BLOCK+BLOCK)[a%256:a%256+n])
                a+=n
                time.sleep(.125)
        except OSError:
            pass

if __name__ == "__main__":
    print(hashlib.sha256(BLOCK*(SIZE//len(BLOCK))+BLOCK[:SIZE%len(BLOCK)]).hexdigest(),flush=True)
    ThreadingHTTPServer(("127.0.0.1",17865),TestHandler).serve_forever()
