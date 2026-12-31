import numpy as np
from models import *

def stall(m,w=2.8,d=1.6,roof='tile',wall='wood',sign=None,h=2.2,awn=None):
    m.box('stone',0,0,0,w+0.2,0.12,d+0.2); m.box(wall,0,0.12,-d/2+0.08,w,h,0.14)
    for x in (-w/2+0.07,w/2-0.07):
        m.box(wall,x,0.12,-0.3,0.14,h,d-0.6); m.box('wood',x,0.12,d/2-0.1,0.13,h,0.13)
    m.box('wood',0,h,d/2-0.1,w,0.14,0.14)
    if roof=='tile': m.hip(h+0.14,w+0.5,d+0.6,0.45,0.88,0.15)
    elif roof=='tin':
        m.box('metal',0,h+0.2,0.1,w+0.4,0.05,d+0.6,rx=8)
        for x in np.arange(-w/2-0.1,w/2+0.2,0.18): m.rod('metal',(x,h+0.29+(d+0.6)/2*0.14,-d/2-0.2),(x,h+0.29-(d+0.6)/2*0.14,d/2+0.4),0.028,6)
    elif roof=='awn':
        n=8
        for i in range(n): m.box(awn[i%2],-w/2+(i+0.5)*w/n,h+0.15,0.25,w/n,0.06,d+0.5,rx=16)
    else: m.box('concrete',0,h+0.12,0,w+0.3,0.2,d+0.3)
    if sign: m.box(sign,0,h-0.3,d/2+0.02,w*0.92,0.36,0.06); m.box('white',0,h-0.17,d/2+0.06,w*0.65,0.09,0.01)
def shelves(m,kind,w=2.4,z=-0.55,ys=(0.7,1.15,1.6)):
    cols=['red','yellow','green','blue','orange','white']
    for j,y in enumerate(ys):
        m.box('wood2',0,y,z,w,0.05,0.35)
        for i,x in enumerate(np.arange(-w/2+0.14,w/2-0.08,0.21)):
            c=cols[(i*2+j)%6]
            if kind=='jar': m.cyl(c,x,y+0.05,z,0.07,0.2,10); m.cyl('metal',x,y+0.25,z,0.05,0.03,10)
            elif kind=='brass': m.lathe('gold',x,y+0.05,z,[(0,0),(0.06,0),(0.09,0.09),(0.04,0.18),(0.06,0.22),(0,0.2)],10)
            elif kind=='pot': m.lathe('clay',x,y+0.05,z,[(0,0),(0.06,0),(0.1,0.1),(0.04,0.2),(0.06,0.24),(0,0.22)],10)
            elif kind=='cloth': m.box(c,x,y+0.05,z,0.17,0.14+0.04*(i%3),0.28)
            else: m.box(c,x,y+0.05,z,0.15,0.24,0.14)
def counter(m,w=2.4,z=0.45,c='wood2',h=0.85):
    m.box(c,0,0.12,z,w,h,0.45); m.box('wood',0,0.12+h,z,w+0.1,0.07,0.55)
def stool(m,x,z,c='red',h=0.45):
    m.box(c,x,h-0.07,z,0.34,0.08,0.34)
    for dx in (-1,1):
        for dz in (-1,1): m.rod(c,(x+dx*0.19,0,z+dz*0.19),(x+dx*0.12,h-0.05,z+dz*0.12),0.035,6)
def sack(m,x,z,c):
    m.lathe('cream',x,0.12,z,[(0,0),(0.19,0),(0.23,0.18),(0.17,0.38),(0.2,0.42),(0,0.4)],12); m.ball(c,x,0.52,z,0.15,1,0.45,1)
def packets(m,x0,x1,z=0.72,y=1.9):
    for i,x in enumerate(np.arange(x0,x1,0.16)):
        for k in range(3): m.box(['red','yellow','blue','green','orange'][(i+k)%5],x,y-k*0.22,z,0.13,0.19,0.03)
def steamer(m,x,y,z):
    for k in range(3): m.cyl('metal',x,y+k*0.14,z,0.24,0.12)
    m.ball('metal',x,y+0.43,z,0.23,1,0.3,1)
def crates(m,rows=3):
    cols=['green','white','red','orange','yellow','leaf']
    for r in range(rows):
        y=0.35+r*0.35; z=0.55-r*0.4
        for i,x in enumerate((-0.9,-0.3,0.3,0.9)):
            m.box('wood2',x,y,z,0.55,0.14,0.42)
            for a in (-0.16,0,0.16):
                for b in (-0.1,0.1): m.ball(cols[(i+r*2)%6],x+a,y+0.19,z+b,0.09)
def table(m,x,z,w=1):
    m.box('wood2',x,0.75,z,w,0.07,0.5)
    for dx in (-w/2+0.07,w/2-0.07):
        for dz in (-0.18,0.18): m.box('wood',x+dx,0.12,z+dz,0.07,0.65,0.07)

def shop(name,fn): R[(S,name)]=fn
def kirana(m):
    stall(m,sign='yellow'); shelves(m,'box'); packets(m,-1.2,-0.55); packets(m,0.6,1.25)
    for x,c in zip((-0.95,-0.45,0.45,0.95),('red','yellow','orange','cream')): sack(m,x,0.55,c)
def momo(m):
    stall(m,wall='wood2',sign='red'); shelves(m,'jar',ys=(1.15,1.55)); counter(m,c='red')
    for x in (-0.7,0,): steamer(m,x,1.04,0.45)
    for x in (-0.9,-0.3,0.3,0.9): stool(m,x,1.15)
    m.cyl('blue',1.65,0,0.4,0.18,0.6); m.cyl('metal',1.65,0.6,0.4,0.09,0.12)
def chiya(m):
    stall(m,roof='tin'); shelves(m,'jar',ys=(1.2,1.6)); counter(m)
    for x in np.linspace(-0.9,0.3,6): m.cyl('metal',x,1.04,0.45,0.07,0.18,10)
    m.lathe('gold',0.8,1.04,0.45,[(0,0),(0.14,0),(0.2,0.15),(0.08,0.28),(0,0.3)],14); m.rod('gold',(0.95,1.15,0.45),(1.15,1.3,0.45),0.025)
    for x in (-0.8,0,0.8): stool(m,x,1.15,'wood2',0.55)
def tarkari(m): stall(m,roof='awn',awn=('blue','cream'),wall='wood2'); crates(m)
def fruitveg(m): stall(m,roof='awn',awn=('green','green'),wall='wood'); crates(m)
def brass(m):
    stall(m,wall='brick'); shelves(m,'brass')
    for x in (-0.8,0,0.8): m.bell(x,1.75,0.45,0.35); m.rod('dark',(x,1.95,0.45),(x,2.2,0.45),0.015)
    table(m,0,0.3,1.6)
    for x in (-0.55,0,0.55): m.finial(x,0.82,0.3,0.6)
def thangka(m):
    stall(m,wall='brick2')
    for x in (-0.82,0,0.82):
        m.box('red',x,0.85,-0.68,0.7,1.15,0.04); m.box('blue',x,0.98,-0.65,0.52,0.86,0.02); m.ball('gold',x,1.45,-0.64,0.18,1,1,0.15)
    table(m,0,0.1,1.4); stool(m,-0.9,0.8,'yellow'); stool(m,0.9,0.8,'green')
    for x in (-0.45,-0.15,0.15,0.45): m.cyl('metal',x,0.82,0.1,0.05,0.14,8)
def khaja(m):
    stall(m,wall='brick'); shelves(m,'pot',1.8); counter(m,2.0,0.35)
    for x in (-0.6,-0.2,0.2,0.6): m.lathe('clay',x,1.04,0.35,[(0,0),(0.08,0),(0.15,0.07),(0,0.05)],12)
    for x in (-1.1,1.1): m.lathe('clay',x,0.12,0.8,[(0,0),(0.15,0),(0.24,0.25),(0.11,0.48),(0.15,0.55),(0,0.52)],14)
def barber(m):
    stall(m,roof='flat',wall='white'); m.box('glass',0,1.0,-0.67,1.6,0.9,0.03); m.box('wood2',0,0.9,-0.55,1.8,0.07,0.3)
    for x in (-0.6,-0.3,0.4): m.cyl('blue',x,0.97,-0.55,0.05,0.2,8)
    m.cyl('metal',0,0.12,0.15,0.22,0.07); m.cyl('metal',0,0.12,0.15,0.07,0.4); m.box('red',0,0.52,0.15,0.55,0.14,0.55); m.box('red',0,0.66,0.42,0.55,0.75,0.12)
    for x in (-0.33,0.33): m.box('dark',x,0.75,0.15,0.08,0.08,0.5)
def clothing(m):
    stall(m,roof='tin',wall='blue'); shelves(m,'cloth',ys=(1.75,)); m.rod('metal',(-1.2,1.65,0.1),(1.2,1.65,0.1),0.025)
    for i,x in enumerate(np.linspace(-0.95,0.95,5)):
        c=['yellow','red','green','white','blue'][i]; m.hull(c,[(x-0.14,1.55,0.05),(x+0.14,1.55,0.05),(x-0.26,0.65,0.05),(x+0.26,0.65,0.05),(x-0.14,1.55,0.15),(x+0.26,0.65,0.15),(x-0.26,0.65,0.15),(x+0.14,1.55,0.15)]); m.rod('metal',(x,1.55,0.1),(x,1.65,0.1),0.012)
def sewing(m,x,z):
    table(m,x,z,0.9); m.box('black',x,0.82,z,0.55,0.08,0.18); m.box('black',x+0.2,0.82,z,0.1,0.32,0.14); m.box('black',x,1.08,z,0.5,0.11,0.14); m.ring('black',x+0.34,1.05,z,0.11,0.025,14)
def tailor(m):
    stall(m,wall='brick'); shelves(m,'cloth',ys=(1.15,1.6)); sewing(m,-0.45,0.35)
    for x,c in zip((0.6,0.85,1.1),('red','blue','green')): m.rod(c,(x,0.12,-0.1),(x,1.5,-0.45),0.11,10)
def tyre(m,x,y,z): m.cyl('black',x,y,z,0.34,0.18); m.cyl('metal',x,y+0.18,z,0.16,0.01)
def repair(m):
    stall(m,roof='tin',wall='concrete',sign='red'); shelves(m,'jar',1.4,ys=(1.3,))
    for k in range(3): tyre(m,-0.95,0.12+k*0.19,0.45)
    for x in np.arange(0.85,1.25,0.13): m.rod('metal',(x,1.05,-0.66),(x,1.55,-0.66),0.022)
    table(m,0.6,-0.3,1.0); m.box('red',0.85,0.12,0.55,0.55,0.4,0.35); m.cyl('blue',0.05,0.12,0.4,0.2,0.45)
def phone(m):
    stall(m,wall='white',sign='blue'); counter(m,c='metal')
    for y in (1.15,1.45):
        for x in np.arange(-1.0,1.05,0.22): m.box('black',x,y,-0.66,0.1,0.2,0.03); m.box('glass',x,y+0.02,-0.64,0.07,0.15,0.01)
    for x in (-0.6,0,0.6): m.box('black',x,1.04,0.45,0.12,0.03,0.24)
    stool(m,0,1.1,'blue',0.55)
def bakery(m):
    stall(m,roof='tin',wall='wood2',sign='orange'); shelves(m,'cloth',ys=(1.3,))
    counter(m,c='white',h=0.45)
    for y in (0.66,0.94,1.22):
        m.box('metal',0,y,0.45,2.2,0.03,0.45)
        for x in np.arange(-0.95,1.0,0.19): m.ball('#c98a3c',x,y+0.09,0.5,0.085,1,0.7,1)
    for x in (-1.1,0,1.1): m.box('metal',x,0.64,0.68,0.04,0.8,0.04)
    m.box('metal',0,1.44,0.45,2.25,0.05,0.5)
def pottery(m):
    stall(m,wall='wood'); shelves(m,'pot')
    for i,x in enumerate(np.linspace(-1,1,6)):
        k=1+0.4*(i%2); m.lathe('clay',x,0.12,0.45,[(0,0),(0.1*k,0),(0.16*k,0.16*k),(0.07*k,0.32*k),(0.1*k,0.38*k),(0,0.36*k)],14)
def handicraft(m):
    stall(m,wall='wood',sign='blue'); shelves(m,'brass'); counter(m,2.0,0.3,h=0.5)
    for x in (-0.65,0,0.65): m.finial(x,0.69,0.3,0.8)
def paan(m):
    stall(m,w=1.4,d=1.2,wall='brick',h=1.9); shelves(m,'jar',1.1,-0.35,(1.2,1.5)); counter(m,1.2,0.3); packets(m,-0.4,0.45,0.52,1.75)
    for x in (-0.35,0,0.35): m.cyl('metal',x,1.04,0.3,0.11,0.1)
for n,f in dict(kirana_pasal=kirana,momo_stall=momo,chiya_pasal=chiya,tarkari_pasal=tarkari,fruit_veg_stall=fruitveg,brass_metalwork_workshop=brass,
 thangka_gallery=thangka,newari_khaja_ghar=khaja,barber_shop=barber,clothing_boutique=clothing,tailoring_shop=tailor,motorbike_repair_garage=repair,
 mobile_repair_stall=phone,bakery=bakery,pottery_shop=pottery,handicraft_emporium=handicraft,paan_kiosk=paan).items(): shop(n,f)

def cartbase(m,c='wood2'):
    m.box(c,0,0.7,0,1.8,0.3,0.9)
    for x in (-0.95,0.95): m.wheel(x,0.42,0,0.42,'wood','metal')
    m.rod('wood',(-0.9,0.8,-0.3),(-1.5,0.9,-0.3),0.035); m.rod('wood',(-0.9,0.8,0.3),(-1.5,0.9,0.3),0.035); m.cyl('wood',0.7,0,0.3,0.04,0.7)
def canopy(m,c,y=2.1):
    for x in (-0.8,0.8):
        for z in (-0.38,0.38): m.cyl('wood',x,1.0,z,0.03,y-1)
    m.hip(y,2.2,1.3,0.3,0.8,0.1,c=c)
def chiyacart(m):
    cartbase(m,'metal'); canopy(m,'cream'); m.cyl('gold',-0.45,1.0,0,0.18,0.45); m.ball('gold',-0.45,1.45,0,0.17,1,0.6,1)
    for x in np.arange(0,0.75,0.17): m.cyl('metal',x,1.0,0.15,0.055,0.14,8)
def vegcart(m):
    cartbase(m); canopy(m,'tile')
    for i,x in enumerate((-0.62,-0.2,0.22,0.64)):
        for dz in (-0.2,0.15):
            for dx in (-0.09,0.09): m.ball(['white','red','leaf','orange'][i],x+dx,1.1,dz,0.12)
def foodcart(m):
    cartbase(m,'clay'); canopy(m,'wood',1.95); m.box('glass',-0.35,1.0,0,0.9,0.55,0.6); m.lathe('dark',0.5,1.0,0,[(0,0),(0.12,0),(0.3,0.14),(0,0.1)])
for n,f in dict(chiya_cart=chiyacart,vegetable_vendor_cart=vegcart,street_food_cart=foodcart).items(): shop(n,f)

# ---------- Characters ----------
def person(m,top='blue',legs='dark',shirt=None,hair='black',skirt=None,hat=None,vest=None,beard=None,robe=None,sit=False,bald=False,shoes='black',x=0,z=0,prop=None):
    hy=0.55 if sit else 0.92
    for sx in (-1,1):
        px=x+sx*0.11
        if sit:
            m.rod(legs,(px,hy,z),(x+sx*0.34,0.14,z+0.34),0.1); m.rod(legs,(x+sx*0.34,0.14,z+0.34),(x-sx*0.08,0.12,z+0.4),0.085)
        else:
            m.rod(skirt and 'skin' or legs,(px,0.1,z),(px,hy,z),0.078); m.box(shoes,px,0,z+0.05,0.14,0.11,0.27)
    if skirt: m.lathe(skirt,x,0.45 if not robe else 0.1,z,[(0,0),(0.27,0),(0.17,0.6 if not robe else 0.95),(0,0.6 if not robe else 0.95)],16)
    m.lathe(top,x,hy-0.04,z,[(0,0),(0.19,0),(0.17,0.2),(0.23,0.5),(0.16,0.6),(0,0.62)],14)
    if vest: m.lathe(vest,x,hy+0.04,z,[(0.19,0),(0.183,0.12),(0.24,0.42),(0.2,0.5),(0.15,0.54)],14)
    if shirt: m.box(shirt,x,hy+0.2,z+0.24,0.08,0.3,0.015)
    sh=hy+0.5
    for sx in (-1,1):
        el=(x+sx*0.32,sh-0.28,z); hd=(x+sx*0.34,sh-0.56,z+0.04)
        if sit: hd=(x+sx*0.18,sh-0.35,z+0.3)
        m.rod(top,(x+sx*0.2,sh,z),el,0.065); m.rod(top,el,hd,0.052); m.ball('skin',*hd,0.055)
    hd=hy+0.81
    m.cyl('skin',x,hy+0.55,z,0.06,0.14); m.ball('skin',x,hd,z,0.15,0.95,1.1,0.95)
    for sx in (-1,1): m.ball('black',x+sx*0.05,hd+0.02,z+0.137,0.017)
    if not bald: m.ball(hair,x,hd+0.055,z-0.025,0.16,1,0.95,1)
    if hair and skirt and not robe: m.ball(hair,x,hd-0.06,z-0.12,0.1,1.1,1.4,0.7)
    if beard: m.ball(beard,x,hd-0.1,z+0.09,0.08,1.2,0.8,0.8)
    if hat=='topi': m.lathe('#8a7d74',x,hd+0.1,z,[(0.155,0),(0.11,0.16),(0,0.18)],14)
    if hat=='black_topi': m.lathe('black',x,hd+0.1,z,[(0.155,0),(0.11,0.17),(0,0.19)],14)
    if hat in('police','cap'):
        c='white' if hat=='police' else 'dark'; m.cyl(c,x,hd+0.11,z,0.155,0.09); m.box('black',x,hd+0.11,z+0.16,0.2,0.025,0.12)
    if hat=='helmet': m.ball('black',x,hd+0.05,z-0.02,0.19); m.box('glass',x,hd-0.02,z+0.155,0.22,0.1,0.04)
    if hat=='sun': m.cyl('cream',x,hd+0.1,z,0.25,0.025); m.cyl('cream',x,hd+0.12,z,0.14,0.11)
    return hy
def who(name,fn=None,**k): R[(P,name)]=fn or (lambda m:person(m,**k))
def strap(m,c,back=True):
    if back: m.box(c,0,1.02,-0.27,0.34,0.45,0.18)
    for sx in (-1,1): m.box('dark',sx*0.12,1.1,0.215,0.045,0.38,0.02)
def rider(m):
    person(m,'dark','blue',prop=None); m.box('dark',0.42,0.65,0.1,0.02,0.02,0.02); m.ball('black',0.36,0.82,0.14,0.17)
def vest_person(m,top,hat,legs='dark'):
    person(m,top,legs,hat=hat,vest='#c8e03a' if hat=='police' else 'orange')
    for y,r in ((1.12,0.205),(1.28,0.235)): m.lathe('white',0,y,0,[(r-0.006,0),(r+0.012,0.045)],14)
def sweeper(m):
    vest_person(m,'cream','cap','#5a4a3a'); m.rod('wood',(0.36,0.75,0.04),(0.5,1.55,0.04),0.025)
    for dx in np.linspace(-0.17,0.17,11): m.rod('#a8874a',(0.36,0.75,0.04),(0.33+dx,0,0.04+dx*0.3),0.012,5)
def musician(m):
    person(m,'white','white',hat='black_topi',sit=True,vest='red'); m.rod('wood2',(-0.28,0.5,0.34),(0.28,0.5,0.34),0.15,16)
    for sx in (-1,1): m.rod('cream',(sx*0.28,0.5,0.34),(sx*0.31,0.5,0.34),0.155,16)
def vendor(m):
    person(m,'cream','dark',hat='topi',vest='white',beard='white',sit=True); stool(m,0,-0.02,'wood2',0.45)
    m.lathe('wood2',0.65,0,0.2,[(0,0),(0.2,0),(0.28,0.35),(0,0.3)])
    for dx,dz in ((0,0),(0.12,0.08),(-0.1,0.1),(0.02,-0.12)): m.ball('leaf',0.65+dx,0.36,0.2+dz,0.1)
def apron(m):
    person(m,'blue','dark',vest='#7a5535',hat='cap',beard='black'); m.box('#7a5535',0,0.55,0.2,0.34,0.5,0.03); m.box('wood2',0.65,0,0,0.45,0.45,0.4)
    for dx in (-0.12,0,0.12): m.ball('red',0.65+dx,0.49,0,0.08)
def student(m): person(m,'white','blue',skirt=None); strap(m,'black'); m.box('cream',0.4,0.35,0.04,0.22,0.3,0.1); m.ball('black',0,1.6,-0.11,0.12,1.1,1.6,0.8)
def schoolgirl(m): person(m,'#2b3553','dark',skirt='#2b3553',shirt='white',shoes='black'); strap(m,'red'); m.box('#2b3553',0,1.15,0.235,0.04,0.3,0.015)
def trekker(m): person(m,'blue','#6b6048',hat='sun',shoes='wood'); strap(m,'green'); m.rod('metal',(0.35,0.9,0.05),(0.5,0,0.2),0.015)
def courier(m): person(m,'dark','blue',hat='helmet',vest='#c8e03a'); strap(m,'black'); m.box('yellow',0,1.15,-0.37,0.3,0.2,0.03)
def conductor(m): person(m,'#4a5a48','dark',beard='black'); m.rod('wood2',(-0.2,1.45,0.2),(0.22,0.95,0.2),0.025); m.box('wood2',0.27,0.82,0.12,0.18,0.18,0.1)
def mechanic(m): person(m,'#33425a','#33425a'); m.cyl('wood2',0,0.88,0,0.197,0.06,14); m.rod('metal',(0.35,0.5,0.05),(0.35,0.9,0.05),0.025)
who('scooter_youth',rider)
who('grandmother_makasi',top='dark',skirt='#5a1f1f',hair='#8b8b8b',vest='red')
who('grandmother_red_sari',top='red',skirt='red',vest='yellow')
who('grandfather_topi',lambda m:(person(m,'white','white',hat='topi',vest='dark',beard='white'),m.rod('wood',(0.36,0.93,0.05),(0.42,0,0.15),0.025)))
who('elderly_man_daura',top='cream',legs='cream',hat='topi',beard='white',vest='wood2')
who('traffic_police',lambda m:vest_person(m,'#8ab4d8','police'))
who('newari_musician',musician); who('college_student',student); who('school_student',schoolgirl); who('street_sweeper',sweeper)
who('trekking_tourist',trekker); who('taxi_driver',top='white',vest='dark',hat='black_topi')
who('shopkeeper_uncle',top='#6e6356',legs='cream',shirt='white',beard='#999999',shoes='dark')
who('young_commuter',lambda m:(person(m,'#6b6a3a','blue',shirt='white'),m.ball('black',0.36,0.82,0.1,0.15)))
who('vegetable_vendor',vendor); who('apron_porter',apron); who('motorcycle_courier',courier); who('microbus_conductor',conductor)
who('motorcycle_mechanic',mechanic); who('buddhist_monk',top='#7a1f24',legs='#7a1f24',skirt='#7a1f24',robe=True,bald=True,shoes='wood')
