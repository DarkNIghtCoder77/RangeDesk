import cv2, sys
import numpy as np
out=cv2.VideoWriter(sys.argv[1],cv2.VideoWriter_fourcc(*'mp4v'),24,(1280,720))
assert out.isOpened()
for frame in range(96):
    im=np.full((720,1280,3),(65,37,12),np.uint8)
    cv2.putText(im,'Private test file',(160,320),cv2.FONT_HERSHEY_SIMPLEX,2.4,(255,255,255),4,cv2.LINE_AA)
    cv2.putText(im,'RangeDesk    /    720p    /    Frame '+str(frame+1),(160,402),cv2.FONT_HERSHEY_SIMPLEX,1,(240,187,145),2,cv2.LINE_AA)
    cv2.rectangle(im,(160,470),(160+(frame+1)*10,478),(255,154,47),-1)
    out.write(im)
out.release()
