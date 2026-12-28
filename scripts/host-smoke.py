"""Use the real Windows host, isolated desktop profile and a synthetic browser frame."""
import json,os,struct,subprocess,time,uuid
from pathlib import Path
root=Path(".scratch",str(uuid.uuid4())).resolve()
root.mkdir(parents=True)
env=dict(os.environ,RANGEDESK_SMOKE=str(root))
bin_dir=Path("target/debug").resolve()
def start(name,**kw):
    return subprocess.Popen([bin_dir/(name+".exe")],env=env,creationflags=subprocess.CREATE_NO_WINDOW,**kw)
def send(request):
    data=json.dumps(request).encode()
    with start("rangedesk-host",stdin=subprocess.PIPE,stdout=subprocess.PIPE) as host:
        output=host.communicate(struct.pack("<I",len(data))+data,timeout=8)[0]
    assert len(output)==struct.unpack("<I",output[:4])[0]+4
    result=json.loads(output[4:])
    assert result["requestId"]==request["requestId"]
    return result["status"]
def check():
    fixture=start("fixture",stdout=subprocess.PIPE)
    desktop=None
    try:
        url=fixture.stdout.readline().decode().strip()
        p=dict(version=1,type="propose_download",requestId=str(uuid.uuid4()),url=url+"/tiny.bin")
        assert send(p)=="error"
        env["RANGEDESK_SOURCE"]=url+"/proposal"
        desktop=start("rangedesk")
        for _ in range(100):
            if (root/"pipe.id").exists():break
            time.sleep(.1)
        time.sleep(1.2)
        assert send(dict(p,path="bad"))=="error"
        assert send(dict(p,url="file:///test"))=="error"
        first=send(p)
        print("Initial response",first,flush=True)
        assert first=="presented"
        assert send(p) in ("presented","accepted")
        time.sleep(.5)
        assert send(p)=="accepted"
        assert desktop.wait(timeout=12)==0
        result=json.loads((root/"result.json").read_text(encoding="utf8"))
        assert len(result["jobs"])==1 and result["jobs"][0]["state"]=="completed",result
        assert (root/"accepted.bin").stat().st_size==1024
        (root/"accepted.bin").unlink()
        print("Missing app, invalid schema, unsupported scheme, duplicate requests and one approved download passed.",root)
    finally:
        if desktop and desktop.poll() is None:desktop.kill()
        fixture.terminate()
check()
