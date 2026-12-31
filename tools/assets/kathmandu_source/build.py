import os, numpy as np
from PIL import Image, ImageDraw, ImageFont
from models3 import *
from lib import rgb
def render(m,S=320):
    tris=[];cols=[]
    for c,l in m.p.items():
        for g in l:
            t=g.triangles; tris.append(t); cols.append(np.tile(rgb(c)[:3],(len(t),1)))
    T=np.concatenate(tris);K=np.concatenate(cols).astype(float)
    a,b=np.radians(28),np.radians(20)
    Ry=np.array([[np.cos(a),0,-np.sin(a)],[0,1,0],[np.sin(a),0,np.cos(a)]]); Rx=np.array([[1,0,0],[0,np.cos(b),-np.sin(b)],[0,np.sin(b),np.cos(b)]])
    V=T.reshape(-1,3)@(Rx@Ry).T
    lo,hi=V.min(0),V.max(0); W=S*2; sc=W*0.9/max(hi[0]-lo[0],hi[1]-lo[1]); mid=(lo+hi)/2
    X=((V[:,0]-mid[0])*sc+W/2).reshape(-1,3); Y=(W/2-(V[:,1]-mid[1])*sc).reshape(-1,3); Z=V[:,2].reshape(-1,3)
    V=V.reshape(-1,3,3); n=np.cross(V[:,1]-V[:,0],V[:,2]-V[:,0]); n/=np.linalg.norm(n,axis=1)[:,None]+1e-12
    n[n[:,2]<0]*=-1
    light=np.array([-.4,.65,.65]); light/=np.linalg.norm(light)
    K=np.clip(K*(0.45+0.7*np.clip(n@light,0,1))[:,None],0,255)
    img=np.full((W,W,3),(176,171,164),float); zb=np.full((W,W),-1e18)
    for x,y,z,c in zip(X,Y,Z,K):
        x0,x1=max(int(x.min()),0),min(int(x.max())+2,W); y0,y1=max(int(y.min()),0),min(int(y.max())+2,W)
        d=(y[1]-y[2])*(x[0]-x[2])+(x[2]-x[1])*(y[0]-y[2])
        if abs(d)<1e-9 or x0>=x1 or y0>=y1: continue
        gx,gy=np.meshgrid(np.arange(x0,x1)+0.5,np.arange(y0,y1)+0.5)
        u=((y[1]-y[2])*(gx-x[2])+(x[2]-x[1])*(gy-y[2]))/d; v=((y[2]-y[0])*(gx-x[2])+(x[0]-x[2])*(gy-y[2]))/d; w=1-u-v
        zz=u*z[0]+v*z[1]+w*z[2]; hit=(u>=-1e-6)&(v>=-1e-6)&(w>=-1e-6)&(zz>zb[y0:y1,x0:x1])
        zb[y0:y1,x0:x1][hit]=zz[hit]; img[y0:y1,x0:x1][hit]=c
    return Image.fromarray(img.astype(np.uint8)).resize((S,S),Image.LANCZOS)
thumbs={};rows=[]
for (cat,name),f in R.items():
    m=M(); f(m); os.makedirs(f'out/{cat}',exist_ok=True); m.export(f'out/{cat}/{name}.glb')
    thumbs.setdefault(cat,[]).append((name,render(m))); rows.append((cat,name,m.tris()))
try: font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
except: font=ImageFont.load_default()
for cat,l in sorted(thumbs.items()):
    n=6; H=((len(l)+n-1)//n)*345+40; sheet=Image.new('RGB',(n*320,H),(176,171,164)); d=ImageDraw.Draw(sheet)
    d.text((12,10),cat[2:].upper()+f' ({len(l)})',fill='black',font=font)
    for i,(name,im) in enumerate(l):
        x,y=(i%n)*320,40+(i//n)*345; sheet.paste(im,(x,y)); d.text((x+160,y+328),name.replace('_',' '),fill='black',font=font,anchor='mm')
    sheet.save(f'preview_{cat[2:]}.png')
open('out/README.txt','w').write('Kathmandu Valley low-poly asset pack\nFormat: glTF binary (.glb), Y-up, front faces +Z, approx. metres, flat PBR colours, no textures or rigs.\n\nfolder/model : triangles\n'+''.join(f'{c}/{n} : {t}\n' for c,n,t in rows))
print(len(rows),sum(t for *_,t in rows),{c:len(l) for c,l in thumbs.items()},max(rows,key=lambda r:r[2]))
