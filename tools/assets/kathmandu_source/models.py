import numpy as np
from lib import M
R={}
def model(cat,name):
    def d(f): R[(cat,name)]=f; return f
    return d
def add(cat,name,f,*a,**k): R[(cat,name)]=lambda m:f(m,*a,**k)
A,B,S,P,E,L='1_newari','2_modern','3_shops','4_characters','5_street','6_landmarks'

# ---------- Newari ----------
def house(m,w=5,d=3.2,floors=3,balcony=True,wing=False,lions=False):
    m.box('stone',0,0,0,w+0.5,0.3,d+0.5); y=0.3; fh=1.45
    for f in range(floors):
        m.box('brick',0,y,0,w,fh,d); m.box('wood',0,y+fh-0.12,0,w+0.14,0.14,d+0.14)
        if f==0:
            m.door(0,y,d/2,0.8,1.05)
            for x in (-w*0.33,w*0.33): m.win(x,y+0.45,d/2,0.55,0.55)
        elif f==1 and balcony:
            m.box('wood',0,y+0.05,d/2+0.2,w*0.62,0.14,0.55)
            for x in np.linspace(-w*0.23,w*0.23,4): m.win(x,y+0.45,d/2+0.12,w*0.11,0.75)
            for x in np.arange(-w*0.3,w*0.31,0.18): m.box('wood2',x,y+0.15,d/2+0.45,0.05,0.3,0.05)
            m.box('wood',0,y+0.45,d/2+0.45,w*0.62,0.07,0.08)
            for x in (-w*0.41,w*0.41): m.win(x,y+0.45,d/2,0.45,0.7)
        else:
            for x in np.linspace(-w*0.33,w*0.33,3): m.win(x,y+0.4,d/2,0.65,0.65)
        for x in (-w/2,w/2):
            m.box('wood',x,y+0.45,0,0.1,0.75,0.7); m.box('dark',x*1.012,y+0.52,0,0.08,0.6,0.55)
        y+=fh
    m.struts(y+0.05,w,d,0.55,0.55); m.hip(y,w+1.4,d+1.4,1.25,0.55,0.08)
    if wing:
        x=w/2+1.3; m.box('brick',x,0.3,0,2.6,1.6,d-0.4); m.door(x,0.3,d/2-0.2,0.6,1.0); m.hip(1.9,3.4,d+0.5,0.8,0.6,0.08,x)
        for dx in (-0.8,0.8): m.finial(dx,y+1.3,0,0.7)
    m.steps(0,d/2+0.55,1.4,2)
    if lions:
        for x in (-1.05,1.05): m.lion(x,0,d/2+0.75,0.8)
add(A,'bahal_house_3storey',house,lions=True)
add(A,'townhouse_2storey',house,w=2.6,d=2.6,floors=2,balcony=False)
add(A,'courtyard_house_with_wing',house,w=4,floors=2,wing=True)

@model(A,'potter_house_brick')
def _(m):
    house(m,3.6,3,2,False)
    m.hip(1.55,4.6,1.5,0.4,0.85,0.15,0,1.8,c='stone2')
    for x in (-1.9,1.9): m.cyl('wood',x,0,2.3,0.07,1.55)
    for x,y in ((-1.2,2.6),(0,2.75),(1.2,2.6)): m.ball('clay',x,y,1.75,0.2); m.rod('clay',(x,y,1.75),(x,y,2.0),0.09)

def pavilion(m,w=4.5,d=2.4,bays=3,storeys=1,back=False,roofh=1.1):
    m.box('stone',0,0,0,w+0.5,0.25,d+0.5); m.box('brick',0,0.25,0,w+0.2,0.45,d+0.2); y=0.7
    if back: m.box('brick',0,y,-d/2+0.15,w,1.5,0.25); m.door(0,y,-d/2+0.3,0.6,1.0)
    for x in np.linspace(-w/2+0.15,w/2-0.15,bays+1):
        for z in (d/2-0.15,-d/2+0.15):
            m.box('stone2',x,y,z,0.28,0.14,0.28); m.box('wood',x,y,z,0.16,1.5,0.16); m.box('wood',x,y+1.3,z,0.5,0.14,0.2)
    y+=1.5; m.box('wood',0,y,0,w+0.1,0.22,d+0.1); y+=0.22
    if storeys==2:
        m.box('wood2',0,y,0,w,1.2,d)
        for x in np.linspace(-w/2+0.5,w/2-0.5,6): m.win(x,y+0.3,d/2,0.45,0.65)
        y+=1.2
    m.struts(y,w,d,0.45,0.45); m.hip(y,w+1.2,d+1.2,roofh,0.55,0.06); m.steps(0,d/2+0.45,1.1,3,h=0.23)
add(A,'pati_resthouse',pavilion,back=True)
add(A,'pati_open_pavilion',pavilion,w=4,bays=3)
add(A,'sattal_2storey_shelter',pavilion,w=5,bays=5,storeys=2)

@model(A,'pati_square_pavilion')
def _(m):
    m.lathe('stone',0,0,0,[(0,0),(1.8,0),(1.8,0.25),(1.6,0.25),(1.6,0.45),(0,0.45)],8)
    for a in np.arange(8)*np.pi/4: m.cyl('wood',1.3*np.cos(a),0.45,1.3*np.sin(a),0.09,1.6)
    m.box('wood',0,2.05,0,2.8,0.18,2.8); m.hip(2.2,3.8,3.8,1.1,0.05,0.05); m.finial(0,3.3,0,0.8); m.box('wood2',0,0.7,0,1,0.1,0.4)

@model(A,'desho_jhya_window_assembly')
def _(m):
    m.box('wood',0,0,0,3.2,2.4,0.25)
    for x in (-1,0,1): m.win(x,0.45,0.14,0.72,1.45,'wood2'); m.ring('wood2',x,1.9,0.2,0.3,0.04,14)
    m.box('wood2',0,0.1,0.1,3.4,0.2,0.3); m.box('wood',0,2.4,0.05,3.6,0.22,0.45); m.finial(0,2.6,0,0.5)

@model(A,'sanjhya_bay_window')
def _(m):
    m.box('wood',0,0.3,0,1.8,1.7,0.4); m.win(0,0.8,0.22,0.6,0.9,'wood2')
    for x in (-0.62,0.62): m.win(x,0.8,0.22,0.3,0.8,'wood2'); m.cyl('wood',x,0,0,0.09,0.3)
    for x in np.arange(-0.8,0.81,0.2): m.box('wood2',x,0.35,0.24,0.08,0.3,0.06)
    m.hip(2.0,2.4,1.1,0.55,0.5,0.1); m.finial(0,2.55,0,0.4)

@model(A,'carved_lattice_window')
def _(m):
    m.box('wood',0,0,0,2,2.6,0.2); m.win(0,0.5,0.12,1.2,1.3); m.ring('wood2',0,1.8,0.18,0.62,0.09)
    for y in np.arange(0.2,2.5,0.25):
        for x in (-0.88,0.88): m.ball('wood2',x,y,0.12,0.07)
    m.box('wood2',0,2.6,0.05,2.3,0.18,0.35); m.box('wood2',0,0,0.05,2.3,0.18,0.35)

@model(A,'dhwakha_carved_doorway')
def _(m):
    m.box('stone',0,0,0,2.4,0.15,0.8); m.box('wood',0,0.15,0,2,2.9,0.2); m.door(0,0.15,0.1,1.2,2.2)
    for x in (-0.9,0.9):
        for y in np.arange(0.3,2.7,0.22): m.ball('wood2',x,y,0.12,0.09)
    m.hull('wood2',[(-1.2,3.05,-0.1),(1.2,3.05,-0.1),(-1.2,3.05,0.15),(1.2,3.05,0.15),(0,3.8,0),(0,3.8,0.15)]); m.ball('gold',0,3.35,0.17,0.17)

@model(A,'bahal_gateway_arch')
def _(m):
    m.box('stone',0,0,0,3.4,0.2,1.1)
    for x in (-1.15,1.15): m.box('brick',x,0.2,0,0.65,2.4,0.7); m.box('wood',x*0.72,0.2,0.36,0.14,2.1,0.1)
    for t in np.linspace(0,np.pi,11): m.box('wood2',-0.85*np.cos(t),2.15+0.85*np.sin(t),0.2,0.36,0.36,0.5,rz=90-np.degrees(t))
    m.box('brick',0,3.15,0,3,0.45,0.7); m.box('wood',0,3.6,0,3.3,0.18,0.85); m.finial(0,3.75,0,0.6)

@model(A,'gate_with_tiled_roof')
def _(m):
    for x in (-1.9,1.9): m.box('brick',x,0,0,1,2.6,0.8); m.lion(x*0.82,0,0.75,0.9)
    m.door(0,0,0,1.9,2.2); m.box('brick',0,2.45,0,2.8,0.4,0.6); m.box('wood',0,2.85,0,5,0.15,0.9)
    m.hip(3,5.6,1.8,0.7,0.65,0.1); m.box('wood',0,3.65,0,2,0.4,0.6); m.hip(4.05,3,1.4,0.6,0.3,0.1); m.finial(0,4.65,0,0.7)

@model(A,'boundary_wall_oil_lamps')
def _(m):
    m.box('stone',0,0,0,5,0.2,0.6); m.box('brick',0,0.2,0,4.8,2,0.4); m.hip(2.2,5.2,0.9,0.4,0.95,0.15)
    for x in np.linspace(-1.9,1.9,5): m.rod('dark',(x,1.9,0.22),(x,1.35,0.22),0.015); m.lathe('gold',x,1.2,0.3,[(0,0),(0.06,0),(0.14,0.12),(0,0.1)],10)

# ---------- Modern ----------
def flats(m,w=4.5,d=3.5,floors=4,cols=('brick',),shut=False,balc=True,stair=False,tanks=2,frame=True):
    fh=1.4
    for f in range(floors):
        y=f*fh; n=len(cols)
        for i,c in enumerate(cols): m.box(c,-w/2+w/n*(i+0.5),y,0,w/n,fh,d)
        if frame:
            m.box('concrete',0,y+fh-0.12,0,w+0.1,0.14,d+0.1)
            for x in (-w/2,0,w/2): m.box('concrete',x,y,d/2,0.16,fh,0.08)
        if f==0 and shut:
            for x in (-w/4,w/4):
                m.box('metal' if x<0 else 'blue',x,0,d/2+0.03,w*0.4,1.05,0.06)
                for k in np.arange(0.08,1.05,0.11): m.box('dark',x,k,d/2+0.065,w*0.4,0.015,0.01)
        else:
            for x in (-w/4,w/4):
                m.win(x,y+0.4,d/2,w*0.22,0.7,'white' if not frame else 'dark',False); m.box('glass',x,y+0.42,d/2+0.035,w*0.2,0.65,0.01)
                if balc and f>0:
                    m.box('concrete',x,y,d/2+0.3,w*0.4,0.1,0.6); m.box('dark',x,y+0.55,d/2+0.58,w*0.4,0.04,0.04)
                    for k in np.arange(-w*0.19,w*0.2,0.14): m.box('dark',x+k,y+0.1,d/2+0.58,0.025,0.45,0.025)
    y=floors*fh; m.box('concrete',0,y,0,w+0.2,0.1,d+0.2)
    for z in (d/2,-d/2): m.box('concrete',0,y+0.1,z,w,0.35,0.1)
    for x in (-w/2,w/2): m.box('concrete',x,y+0.1,0,0.1,0.35,d)
    for i in range(tanks):
        x=-w/2+0.7+i*1.0; m.cyl('black',x,y+0.1,-d/4,0.42,0.95); m.cyl('black',x,y+1.05,-d/4,0.18,0.1)
    if stair:
        for f in range(floors):
            for k in range(8): m.box('concrete',w/2+0.45,f*fh+k*fh/8,-d/2+0.3+k*(d-0.6)/8,0.8,0.1,0.4)
            m.rod('dark',(w/2+0.85,f*fh+0.6,-d/2+0.3),(w/2+0.85,f*fh+fh+0.6,d/2-0.3),0.03)
add(B,'concrete_frame_house_4storey',flats)
add(B,'commercial_midrise_shopfront',flats,floors=3,cols=('cream',),shut=True,balc=False)
add(B,'colorful_mixed_use_building',flats,w=5,floors=3,cols=('pink','white','mint'),shut=True)
add(B,'brick_apartment_outer_stairs',flats,w=3.4,floors=3,stair=True,tanks=0)
add(B,'contemporary_commercial_2storey',flats,w=4,d=3,floors=2,cols=('cream',),balc=False,tanks=1)

@model(B,'curved_balcony_building')
def _(m):
    for f in range(4):
        y=f*1.35; m.box('cream',0,y,-0.3,4,1.35,2.6); m.cyl('cream',2,y,-0.3,1.3,1.35,24)
        m.box('white',0,y+1.25,-0.3,4.2,0.14,2.8); m.cyl('white',2,y+1.25,-0.3,1.5,0.14,24)
        for x in (-1.4,-0.2,1):
            if f: m.win(x,y+0.35,1.0,0.7,0.7,'dark',False)
            else: m.box('metal',x,0,1.02,1,1,0.05)
        if f:
            for a in np.linspace(0,np.pi,14): m.cyl('dark',2+1.45*np.cos(a),y,-0.3+1.45*np.sin(a),0.025,0.5)
    m.box('cream',-0.8,5.4,-0.6,1.6,0.9,1.4); m.hip(6.3,2,1.8,0.4,0.6,0.1,-0.8,-0.6)

@model(B,'pillar_building_under_construction')
def _(m):
    for x in (-2.2,-0.7,0.8,2.2):
        for z in (-1.4,1.4):
            m.box('concrete',x,0,z,0.22,4.2,0.22)
            for dx in (-0.06,0.06): m.rod('brick2',(x+dx,4.2,z),(x+dx,4.8,z),0.02)
    for y in (0,1.4,2.8,4.1): m.box('concrete',0,y,0,4.8,0.16,3.2)
    m.box('brick',-1.45,0.16,-1.4,1.3,1.24,0.14); m.box('brick',1.5,1.56,-1.4,1.2,1.24,0.14); m.box('brick',-2.2,0.16,0,0.14,1.24,2.6); m.box('brick',1.5,0.16,1.4,1.2,0.8,0.14)

@model(B,'metal_shutter_garage_bay')
def _(m):
    m.box('concrete',0,0,0,4,2.8,2.4); m.box('metal',0,0,1.22,3,2.2,0.06)
    for y in np.arange(0.06,2.2,0.12): m.box('dark',0,y,1.256,3,0.018,0.01)
    m.box('metal',0,2.2,1.28,3.2,0.3,0.2); m.box('dark',0,2.8,0.1,4.4,0.14,2.8); m.box('yellow',1.75,1.3,1.22,0.25,0.4,0.08)

@model(B,'glass_door_shop_unit')
def _(m):
    m.box('concrete',0,0,0,3.6,2.8,2.4); m.box('metal',0,1.9,1.25,3.1,0.55,0.12)
    for x in (-1,0,1): m.box('glass',x,0.05,1.22,0.95,1.85,0.05); m.box('metal',x-0.49,0,1.25,0.06,1.9,0.06)
    m.box('metal',1.49,0,1.25,0.06,1.9,0.06); m.box('dark',0,2.8,0.1,3.9,0.15,2.7)

def tank(m,x,y,z):
    m.cyl('black',x,y,z,0.55,1.1); m.cyl('black',x,y+1.1,z,0.45,0.1); m.cyl('dark',x,y+1.2,z,0.18,0.1)
    for k in (0.3,0.7): m.cyl('dark',x,y+k,z,0.57,0.05)
def rail(m,w,d,y):
    for x in np.arange(-w/2,w/2+0.01,0.4):
        for z in (d/2,-d/2): m.box('dark',x,y,z,0.04,0.7,0.04)
    for z in np.arange(-d/2,d/2+0.01,0.4):
        for x in (w/2,-w/2): m.box('dark',x,y,z,0.04,0.7,0.04)
    for z in (d/2,-d/2): m.box('dark',0,y+0.7,z,w,0.05,0.05)
    for x in (w/2,-w/2): m.box('dark',x,y+0.7,0,0.05,0.05,d)

@model(B,'rooftop_solar_terrace')
def _(m):
    m.box('concrete',0,0,0,5,0.3,3.4); rail(m,4.9,3.3,0.3); tank(m,-1.6,0.3,-0.5)
    for x in (-2.3,2.3):
        for z in (-1.5,0.3): m.cyl('metal',x,0.3,z,0.05,2.1 if z<0 else 1.8)
    m.box('metal',-1.25,2.2,-0.6,2.6,0.07,2.3,rx=9); m.box('tile',1.25,2.2,-0.6,2.5,0.07,2.3,rx=9)
    for x in (-0.1,0.75,1.6): m.box('blue',x,0.8,0.85,0.78,0.06,1.3,rx=35); m.box('metal',x,0.3,0.55,0.06,0.9,0.06)
    m.rod('white',(-0.3,1.6,0.2),(1.8,1.6,0.2),0.26,16); m.ball('white',2.1,1.3,-0.2,0.38,1,1,0.3)

@model(B,'rooftop_water_tanks_laundry')
def _(m):
    m.box('concrete',0,0,0,5,1.2,3.4); rail(m,4.9,3.3,1.2); m.box('white',0,1.2,-0.6,1.8,1.4,1.4); m.door(0,1.2,0.1,0.5,0.9,'metal')
    for x in (-0.45,0.65): tank(m,x,2.6,-0.6)
    for x in (-2.3,2.3): m.cyl('metal',x,1.2,0.9,0.04,1.8)
    m.rod('dark',(-2.3,2.95,0.9),(2.3,2.95,0.9),0.012)
    for x,c in zip((-1.9,-1.45,1.1,1.5,1.9),('dark','blue','red','green','blue')): m.box(c,x,2.45,0.9,0.28,0.5,0.03)

@model(B,'water_tank_stand_double')
def _(m):
    for x in (-1.4,0,1.4):
        for z in (-0.55,0.55): m.box('dark',x,0,z,0.12,1.8,0.12)
    for x in (-0.7,0.7): m.rod('dark',(x-0.7,0.1,0.55),(x+0.7,1.7,0.55),0.035)
    m.box('metal',0,1.8,0,3.1,0.14,1.4); tank(m,-0.72,1.94,0); tank(m,0.72,1.94,0)

@model(B,'exterior_staircase_entry')
def _(m):
    m.box('concrete',-1.4,0,0,1.8,3.6,2); m.door(-1.4,0,1.0,0.8,1.6)
    for k in range(12): m.box('concrete',2.0-k*0.22,k*0.19,0.5,0.3,0.19,1)
    m.box('concrete',-0.1,2.1,0.5,1.0,0.18,1.1); m.box('concrete',1.2,0,0.5,0.3,0.9,1)
    for k in range(12): m.cyl('metal',2.0-k*0.22,(k+1)*0.19,0.97,0.02,0.7)
    m.rod('metal',(2.0,0.89,0.97),(-0.42,2.98,0.97),0.04)

@model(B,'balcony_window_bay')
def _(m):
    m.box('concrete',0,0,0,3.6,2.8,1); m.box('concrete',-0.5,0.3,0.7,1.9,2.2,0.5); m.win(-0.5,0.9,0.97,1.4,1,'dark',False)
    for x in np.arange(-1.15,0.2,0.16): m.box('dark',x,0.9,1.05,0.025,1,0.025)
    m.box('concrete',-0.5,2.5,0.7,2.2,0.14,0.75); m.win(1.15,0.9,0.52,0.6,1,'dark',False); m.box('concrete',0,2.8,0.1,4,0.18,1.5)

@model(B,'cantilevered_balcony')
def _(m):
    m.box('cream',0,0,0,4.4,3,1.6); m.box('concrete',0,3,0,4.8,0.16,2); m.door(0.9,1.3,0.8,0.7,1.3)
    m.box('concrete',0.5,1.15,1.3,3.8,0.16,1)
    for x in np.arange(-1.35,2.41,0.2): m.box('dark',x,1.31,1.76,0.03,0.7,0.03)
    m.box('dark',0.5,2.0,1.76,3.8,0.05,0.05); m.win(-1.2,1.6,0.8,0.8,0.7,'dark',False); m.box('metal',-1.5,0.8,0.83,0.4,0.5,0.08)
