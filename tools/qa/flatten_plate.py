# used once, December 2026, for the four carrier plates of Shattered Sword (the photographs are the owner's and not in the repository)
# flatten a book plate: each half has a known deck end and a shared feature seen in both halves; scale flat, falling linearly near the fold
import numpy as np
from PIL import Image,ImageDraw,ImageFont
import sys
S=sys.argv[1]+'/'  # the folder with the photographs of the pages and our views from above (close&k=...&elev=2&flat=top)
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13)
# file, A,B(ft); left: stern px, shared px, fold px; right: shared px, bow px; centre-line points (px,py) each half; how far from the fold the scale begins to fall
C={'kaga':('ka',-412,392,(196,888,935),(964,1671,948),[(196,1094),(400,1096),(700,1094),(935,1087)],[(948,1087),(1100,1087),(1300,1087),(1500,1086),(1671,1083)]),
 'akagi':('ak',-425,392,(128,957,1000),(1024,1841,1000),[(128,1261),(560,1257),(800,1254),(1000,1263)],[(1000,1262),(1200,1246),(1400,1244),(1600,1246),(1841,1254)]),
 'soryu':('so',-362.5,348,(227,1008,1035),(1088,1804,1040),[(227,1217),(520,1215),(800,1208),(1035,1196)],[(1040,1199),(1200,1206),(1400,1207),(1600,1203),(1804,1197)]),
 'hiryu':('hi',-362.5,348,(151,934,998),(1031,1782,1005),[(151,1344),(520,1342),(800,1338),(998,1325)],[(1005,1328),(1200,1352),(1400,1360),(1600,1361),(1782,1359)])}
R=250.;k=2
V={'kaga':1.08,'soryu':1.08,'hiryu':1.055,'akagi':1.01}
def scale(x,fold,r0): d=np.abs(x-fold); return np.where(d<R, r0+(1-r0)*d/R, 1.)
def build(n,r0=0.66):
  f,A,B,L,Q,cl,cr=C[n];im=np.asarray(Image.open(S+f'bk_{f}.png')).astype(float);g=im.shape[1]/2000
  def dist(a,b,fold): x=np.linspace(a,b,4000);return np.trapezoid(1/scale(x,fold,r0),x)
  s=(dist(L[0],L[1],L[2])+dist(Q[0],Q[1],Q[2]))/(B-A)   # px a foot, flat part
  xs=A+dist(L[0],L[1],L[2])/s
  W=int((B-A+80)*k);H=150*k;out=np.zeros((H,W,3));ft=A-40+np.arange(W)/k
  for side in(0,1):
    e,fold,c=(L,L[2],cl) if side==0 else ((Q[0],Q[1],Q[2]),Q[2],cr)
    px=np.linspace((L[0]-120) if side==0 else Q[0]-1,L[1]+1 if side==0 else Q[1]+120,6000);cum=np.concatenate([[0],np.cumsum(np.diff(px)/((scale(px[1:],fold,r0)+scale(px[:-1],fold,r0))/2))])/s
    ref=np.interp(L[0],px,cum) if side==0 else np.interp(Q[1],px,cum);F_=cum-ref+(A if side==0 else B)
    m=(ft<=xs) if side==0 else (ft>xs);X=np.interp(ft[m],F_,px);Yc=np.interp(X,[p[0] for p in c],[p[1] for p in c])
    v=(np.arange(H)-H/2)/k*s*V[n]
    xx=np.clip((X*g).astype(int),0,im.shape[1]-1);yy=np.clip(((Yc[None]+v[:,None])*g).astype(int),0,im.shape[0]-1);out[:,m]=im[yy,xx[None].repeat(H,0)]
  return Image.fromarray(out.astype('uint8')),s,xs
if __name__=='__main__':
  for i,n in enumerate(['kaga','akagi','soryu','hiryu']):
    im,s,xs=build(n);A,B=C[n][1:3];m=Image.open(S+('ft1.png' if n in('akagi','kaga') else 'ft2.png')).convert('RGB');row=300 if n in('hiryu','kaga') else 0
    m=m.crop((0,row,1720,row+300));x0=860+int((A-40)*k);m=m.crop((x0,0,x0+im.width,300))
    W=Image.new('RGB',(im.width,600));W.paste(im,(0,0));W.paste(m,(0,300));d=ImageDraw.Draw(W)
    for x in range(-420,421,20):
      X=(x-A+40)*k
      if 0<X<im.width: d.line((X,0,X,600),fill=(255,0,0) if x%100==0 else (255,150,130),width=1);d.text((X+1,1 if x%40==0 else 588),str(x),(255,0,0),F)
    W.save(S+f'fl_{n}.png');print(n,'px/ft',round(s,3),'shared at',round(xs,1))
