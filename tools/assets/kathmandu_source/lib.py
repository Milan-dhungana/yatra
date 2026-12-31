import numpy as np, trimesh
from trimesh.transformations import rotation_matrix as rot, translation_matrix as tr
C=dict(brick='#a8553a',brick2='#8f4632',wood='#4a2f20',wood2='#6e4a30',tile='#9c4a32',tile2='#7d3a28',stone='#8d8a82',stone2='#6f6c66',
 gold='#d1a33a',white='#e8e4da',concrete='#b4aea2',glass='#6f93a6',metal='#8b9096',dark='#2b2b2e',black='#18181a',red='#b8322c',blue='#2f66a8',
 green='#3f7d3a',yellow='#e0b32e',orange='#e06a22',cream='#e6d8b5',pink='#d98a9a',mint='#9cc79a',skin='#b9805a',leaf='#4f7a35',water='#8cc6e0',clay='#b5653e')
def rgb(c):
    h=C.get(c,c).lstrip('#'); return [int(h[i:i+2],16) for i in (0,2,4)]+[255]
class M:
    def __init__(s): s.p={}
    def add(s,m,c): s.p.setdefault(c,[]).append(m); return m
    # box: centre x,z and BASE y
    def box(s,c,x,y,z,w,h,d,ry=0,rx=0,rz=0):
        m=trimesh.creation.box((w,h,d))
        for a,v in ((rx,[1,0,0]),(rz,[0,0,1]),(ry,[0,1,0])):
            if a: m.apply_transform(rot(np.radians(a),v))
        m.apply_translation((x,y+h/2,z)); return s.add(m,c)
    def rod(s,c,a,b,r,n=8):
        return s.add(trimesh.creation.cylinder(radius=r,segment=(a,b),sections=n),c)
    def cyl(s,c,x,y,z,r,h,n=16): return s.rod(c,(x,y,z),(x,y+h,z),r,n)
    def lathe(s,c,x,y,z,prof,n=20):  # prof=[(r,y)...]
        V=[];F=[];k=len(prof)
        for i in range(n):
            a=2*np.pi*i/n
            V+=[(x+r*np.cos(a),y+h,z+r*np.sin(a)) for r,h in prof]
        for i in range(n):
            j=(i+1)%n
            for q in range(k-1):
                A,B,D,E=i*k+q,i*k+q+1,j*k+q,j*k+q+1
                F+=[(A,B,E),(A,E,D)]
        return s.add(trimesh.Trimesh(V,F),c)
    def ball(s,c,x,y,z,r,sx=1,sy=1,sz=1):
        m=trimesh.creation.icosphere(2,r); m.apply_scale((sx,sy,sz)); m.apply_translation((x,y,z)); return s.add(m,c)
    def hull(s,c,pts): return s.add(trimesh.Trimesh(pts).convex_hull,c)
    def ring(s,c,x,y,z,R,r,n=28):  # vertical ring in XY plane
        P=[(x+R*np.cos(t),y+R*np.sin(t),z) for t in np.linspace(0,2*np.pi,n+1)]
        for a,b in zip(P,P[1:]): s.rod(c,a,b,r,6)
    # hip roof with tile ribs; w,d = eave size, top fraction tw,td
    def hip(s,y,w,d,h,tw=0.35,td=0.1,x=0,z=0,c='tile'):
        E=[(-w/2,y,-d/2),(w/2,y,-d/2),(w/2,y,d/2),(-w/2,y,d/2)]
        T=[(-w*tw/2,y+h,-d*td/2),(w*tw/2,y+h,-d*td/2),(w*tw/2,y+h,d*td/2),(-w*tw/2,y+h,d*td/2)]
        off=lambda P:[(a+x,b,e+z) for a,b,e in P]
        E,T=off(E),off(T)
        s.hull(c,E+T)
        for i in range(4):
            j=(i+1)%4; L=np.linalg.norm(np.subtract(E[j],E[i])); n=max(3,int(L/0.28))
            for k in range(n+1):
                f=k/n
                a=np.add(E[i],np.subtract(E[j],E[i])*f); b=np.add(T[i],np.subtract(T[j],T[i])*f)
                s.rod('tile2',a,b,0.035,5)
            s.rod('wood',E[i],E[j],0.07,6); s.rod('tile2',E[i],T[i],0.08,6)
        s.box('tile2',x,y+h-0.03,z,w*tw+0.15,0.14,max(d*td,0.12))
    def struts(s,y,w,d,drop,out,x=0,z=0,step=0.7):
        for side,sz in ((w,d/2),(w,-d/2)):
            for k in np.arange(-side/2+0.15,side/2,step):
                sg=np.sign(sz); s.rod('wood',(x+k,y-drop,z+sz),(x+k,y,z+sz+sg*out),0.05,6)
        for sx in (w/2,-w/2):
            for k in np.arange(-d/2+0.15,d/2,step):
                s.rod('wood',(x+sx,y-drop,z+k),(x+sx+np.sign(sx)*out,y,z+k),0.05,6)
    # carved window on a front face at z
    def win(s,x,y,z,w,h,frame='wood',lat=True,roof=False):
        s.box('dark',x,y,z,w,h,0.06)
        s.box(frame,x,y-0.08,z+0.03,w+0.24,0.09,0.14); s.box(frame,x,y+h,z+0.03,w+0.3,0.11,0.16)
        for sx in (-1,1): s.box(frame,x+sx*(w/2+0.03),y,z+0.04,0.08,h,0.1)
        if lat:
            for k in np.arange(-w/2+0.12,w/2-0.02,0.14): s.box('wood2',x+k,y,z+0.05,0.03,h,0.02)
            for k in np.arange(0.12,h-0.02,0.14): s.box('wood2',x,y+k,z+0.055,w,0.03,0.02)
        else: s.box(frame,x,y,z+0.05,0.05,h,0.03)
        if roof: s.hip(y+h+0.1,w+0.6,0.6,0.28,0.7,0.2,x,z+0.1)
    def door(s,x,y,z,w,h,c='wood2'):
        s.box('wood',x,y,z,w+0.36,h+0.18,0.1); s.box(c,x,y,z+0.06,w,h,0.04); s.box('wood',x,y,z+0.085,0.05,h,0.02)
        s.box('wood',x,y+h+0.18,z+0.02,w+0.8,0.16,0.14)
        for sx in (-1,1):
            s.ball('gold',x+sx*0.12,y+h*0.5,z+0.1,0.05)
            for k in (0.2,0.75): s.ball('gold',x+sx*w*0.33,y+h*k,z+0.09,0.035)
    def steps(s,x,z,w,n=3,c='stone',h=0.14,dp=0.28):
        for i in range(n): s.box(c,x,i*h,z+(n-1-i)*dp/2,w,h,dp*(n-i))
    def lion(s,x,y,z,k=1,c='stone'):
        s.box('stone2',x,y,z,0.45*k,0.12*k,0.6*k)
        s.ball(c,x,y+0.34*k,z-0.08*k,0.2*k,1,1.15,1.2); s.ball(c,x,y+0.68*k,z+0.08*k,0.19*k); s.ball(c,x,y+0.64*k,z+0.22*k,0.09*k)
        for sx in (-1,1):
            s.rod(c,(x+sx*0.11*k,y+0.1*k,z+0.18*k),(x+sx*0.1*k,y+0.45*k,z+0.08*k),0.06*k)
            s.ball(c,x+sx*0.12*k,y+0.86*k,z+0.05*k,0.05*k)
    def bell(s,x,y,z,k=1):
        s.lathe('gold',x,y,z,[(0,0.02*k),(0.34*k,0),(0.28*k,0.1*k),(0.22*k,0.4*k),(0.13*k,0.52*k),(0,0.55*k)])
        s.ball('dark',x,y-0.02*k,z,0.06*k); s.rod('dark',(x,y+0.5*k,z),(x,y+0.7*k,z),0.04*k)
    def finial(s,x,y,z,k=1):
        s.lathe('gold',x,y,z,[(0,0),(0.2*k,0),(0.1*k,0.1*k),(0.18*k,0.22*k),(0.06*k,0.34*k),(0.09*k,0.42*k),(0,0.7*k)],12)
    def wheel(s,x,y,z,R,c='black',hub='metal',side=True):
        a=(x-0.07,y,z) if side else (x,y,z-0.07); b=(x+0.07,y,z) if side else (x,y,z+0.07)
        s.rod(c,a,b,R,18); s.rod(hub,np.add(a,np.subtract(a,b)*0.1),np.add(b,np.subtract(b,a)*0.1),R*0.45,12)
    def export(s,path):
        sc=trimesh.Scene()
        for c,l in s.p.items():
            m=trimesh.util.concatenate(l); m.unmerge_vertices()
            m.visual=trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(
                name=c,baseColorFactor=rgb(c),metallicFactor=0.6 if c in('gold','metal') else 0.0,
                roughnessFactor=0.25 if c=='glass' else 0.45 if c in('gold','metal') else 0.9,doubleSided=True))
            sc.add_geometry(m,geom_name=c,node_name=c)
        sc.export(path)
    def tris(s): return sum(len(m.faces) for l in s.p.values() for m in l)
