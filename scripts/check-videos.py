from pathlib import Path
import hashlib,json,cv2,sqlite3,sys
root=Path("artifacts/video-tests")
summary=json.loads((root/"checks.json").read_text())
src=Path(sys.argv[1])/'history.sqlite'
with sqlite3.connect(src.as_uri()+"?mode=ro",uri=True) as db:
    rows=[json.loads(row[0]) for row in db.execute("SELECT snapshot FROM downloads")]
assert len(rows)==4
assert len(set(j['request_id'] for j in rows))==4
for row in summary['checks']:
    name=row['file']
    f=root/name
    j=next(r for r in rows if r['name']==name)
    with f.open('rb') as fp:digest=hashlib.file_digest(fp,"sha256").hexdigest()
    assert row['sha256']==digest==j['hash']
    assert f.stat().st_size==int(row['bytes']) and row["state"]==j['state']=="completed"
    clip=cv2.VideoCapture(str(f))
    w,h=[int(clip.get(p)) for p in (cv2.CAP_PROP_FRAME_WIDTH,cv2.CAP_PROP_FRAME_HEIGHT)]
    assert h==(2160 if '4K' in name else 1080 if '1080p' in name else 720)
    frames=int(clip.get(cv2.CAP_PROP_FRAME_COUNT));fps=clip.get(cv2.CAP_PROP_FPS)
    for pos in (0,frames//2,frames-2):
        clip.set(cv2.CAP_PROP_POS_FRAMES,pos)
        ok,frame=clip.read()
        assert ok and frame.shape[:2]==(h,w)
    clip.release()
    row.update(dict(dimensions=f"{w}x{h}",frames=frames,duration=round(frames/fps,2),verified=True))
    print(name,row["dimensions"],row["duration"],row["ranges"],digest,flush=True)
assert summary["withoutTicket"]==403 and summary["authorizedRequests"]>=2
summary["notes"]="The two public NASA titles are publisher copies. The private test is a generated 4-second clip, separate from Instagram. Hashes match the downloaded bytes and desktop history. Frame samples decoded near start, middle and end."
(root/"verification.json").write_text(json.dumps(summary,indent=2))
