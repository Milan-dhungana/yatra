import numpy as np
from models2 import *
def on(cat,name):
    def d(f): R[(cat,name)]=f; return f
    return d
# ---------- Street & vehicles ----------
@on(E,'utility_pole_cable_clutter')
def _(m):
    m.cyl('stone2',0,0,0,0.14,5)
    for i,y in enumerate((4.8,4.35,3.9)):
        m.box('dark',0,y,0,1.5,0.09,0.09)
        for x in (-0.68,-0.45,0.45,0.68):
            m.cyl('white',x,y+0.09,0,0.04,0.12,8)
            a=(x,y+0.18,0); mid=(x*1.6,y-0.45-0.1*i,1.2); m.rod('black',a,mid,0.014,5); m.rod('black',mid,(x*2.2,y-0.2,2.4),0.014,5); m.rod('black',a,(x*2.2,y-0.3,-2.2),0.014,5)
    for k in range(5): m.ring('black',0.1,3.1-k*0.06,0.17+k*0.015,0.3,0.018,16)
    m.box('metal',-0.28,2.2,0,0.35,0.65,0.3)
@on(E,'street_lamp_modern')
def _(m):
    m.cyl('metal',0,0,0,0.08,4.2); m.rod('metal',(0,4.2,0),(1.0,4.7,0),0.05); m.box('metal',1.2,4.65,0,0.55,0.14,0.26,rz=8); m.box('#fff2b0',1.22,4.62,0,0.42,0.03,0.2,rz=8); m.box('white',0.22,2.6,0,0.3,0.7,0.03)
@on(E,'tuki_lantern_post')
def _(m):
    m.lathe('dark',0,0,0,[(0,0),(0.3,0),(0.12,0.25),(0.07,0.5),(0.06,2.6),(0.14,2.7),(0,2.75)],12); m.box('#ffd36a',0,2.75,0,0.28,0.38,0.28)
    for x in (-0.14,0.14):
        for z in (-0.14,0.14): m.box('dark',x,2.75,z,0.035,0.4,0.035)
    m.hip(3.13,0.5,0.5,0.22,0.1,0.1,c='dark')
def stripes(m,w,y,z,h,d):
    for i,x in enumerate(np.arange(-w/2+0.2,w/2,0.4)): m.box('yellow' if i%2 else 'black',x,y,z,0.4,h,d)
@on(E,'road_divider_barrier')
def _(m): m.box('concrete',0,0,0,4,0.2,0.6); stripes(m,4,0.2,0,0.3,0.34)
@on(E,'road_divider_planter')
def _(m):
    m.box('concrete',0,0,0,3.6,0.25,1); stripes(m,3.6,0.25,0.35,0.28,0.25); m.box('concrete',0,0.25,-0.35,3.6,0.28,0.25)
    for x in (-1.3,0,1.3):
        for dx,dy in ((0,0.5),(0.2,0.38),(-0.2,0.4)): m.ball('leaf',x+dx,dy,0,0.22)
@on(E,'speed_bump')
def _(m):
    for i,x in enumerate(np.arange(-1.6,1.8,0.4)): m.hull('yellow' if i%2 else 'black',[(x+a,y,z) for a in (-0.2,0.2) for y,z in ((0,-0.3),(0,0.3),(0.14,-0.1),(0.14,0.1))])
@on(E,'construction_barrier_and_cones')
def _(m):
    m.hull('concrete',[(x,y,z) for x in (-1.8,-0.2) for y,z in ((0,-0.35),(0,0.35),(0.8,-0.12),(0.8,0.12))]); stripes_x=[m.box('yellow' if i%2 else 'black',-1.65+i*0.26,0.8,0,0.26,0.1,0.26) for i in range(6)]
    for x in (0.3,1.0,1.7):
        m.box('orange',x,0,0,0.5,0.06,0.5); m.lathe('orange',x,0.06,0,[(0.18,0),(0.04,0.8),(0,0.82)],14); m.cyl('white',x,0.36,0,0.125,0.12,14)
@on(E,'wheelie_bin_hub')
def _(m):
    for x,c in ((-1,'green'),(0,'blue')):
        m.box(c,x,0.12,0,0.75,1,0.7); m.box(c,x,1.12,0,0.82,0.1,0.78); m.box('white',x,0.6,0.36,0.3,0.25,0.01)
        for s in (-0.3,0.3): m.wheel(x+s,0.13,-0.3,0.13)
    for x in np.arange(0.65,1.46,0.16):
        for z in (-0.4,0.4): m.box('metal',x,0,z,0.03,1.4,0.03)
    for y in np.arange(0.2,1.5,0.3):
        for z in (-0.4,0.4): m.box('metal',1.05,y,z,0.85,0.03,0.03)
@on(E,'brick_trash_bin')
def _(m): m.box('stone',0,0,0,1.2,0.15,0.9); m.box('brick',0,0.15,0,1,1.3,0.75); m.box('black',0,0.95,0.38,0.6,0.35,0.02); m.box('red',0,0.55,0.38,0.7,0.28,0.02); m.box('concrete',0,1.45,0,1.2,0.14,0.95)
@on(E,'water_tank_street_stand')
def _(m):
    for x in (-0.55,0.55):
        for z in (-0.55,0.55): m.rod('dark',(x*1.2,0,z*1.2),(x,1.9,z),0.05)
    m.box('dark',0,1.9,0,1.3,0.1,1.3); tank(m,0,2,0); m.rod('metal',(0.55,2.2,0),(0.85,2.2,0),0.04); m.rod('metal',(0.85,2.2,0),(0.85,0.5,0),0.04); m.box('blue',0.85,0,0,0.25,0.5,0.25)
@on(E,'public_drinking_tap')
def _(m): m.box('stone',0,0,0,1.2,0.15,1.2); m.cyl('green',0,0.15,0,0.1,1.2); m.ball('green',0,1.38,0,0.13); m.rod('green',(0,1.15,0),(0,1.15,0.32),0.045); m.rod('water',(0,1.12,0.32),(0,0.16,0.32),0.015)
@on(E,'blue_water_tank_taps')
def _(m):
    m.box('concrete',0,0,0,2.4,0.3,1.2); m.box('blue',0,0.3,0,2,1.3,0.8); m.box('blue',0,1.6,0,2.1,0.1,0.9)
    for x in (-0.6,0,0.6): m.rod('gold',(x,1.1,0.4),(x,1.1,0.55),0.04); m.rod('gold',(x,1.1,0.55),(x,0.98,0.55),0.035)
@on(E,'corrugated_tin_fence')
def _(m):
    for i,x in enumerate(np.arange(-2,2.01,0.14)): m.cyl('brick2' if i%9 in(3,4) else 'metal',x,0.15,0.03*(i%2),0.075,1.6,8)
    for x in (-2,-0.7,0.7,2): m.box('wood',x,0,-0.12,0.12,1.9,0.12)
    for y in (0.4,1.45): m.box('wood',0,y,-0.1,4.2,0.1,0.08)
@on(E,'plastic_stools_and_table')
def _(m):
    m.box('green',0,0.66,0,0.9,0.07,0.9)
    for x in (-0.35,0.35):
        for z in (-0.35,0.35): m.rod('green',(x,0,z),(x*0.85,0.68,z*0.85),0.045)
    for x,z,c in ((-0.85,0,'red'),(0.85,0,'blue'),(0,0.85,'yellow'),(0,-0.85,'red'),(0.7,0.7,'blue')): stool(m,x,z,c)
@on(E,'tempo_three_wheeler')
def _(m):
    m.box('blue',0,0.35,-0.3,1.5,0.6,2.0); m.hull('blue',[(x,y,z) for x in (-0.75,0.75) for y,z in ((0.35,0.7),(0.95,0.7),(0.95,1.15),(0.4,1.6))])
    for x in (-0.72,0.72):
        for z in (-1.25,0.05,0.7): m.box('blue',x,0.95,z,0.08,0.95,0.08)
    m.hull('dark',[(x,y,z) for x,y in ((-0.78,1.9),(0.78,1.9),(-0.55,2.1),(0.55,2.1)) for z in (-1.3,0.95)])
    m.box('blue',0,0.95,-1.25,1.5,0.95,0.08); m.box('glass',0,1.05,0.93,1.36,0.7,0.04,rx=-22)
    for x in (-0.5,0.5): m.box('brick2',x,0.95,-0.6,0.4,0.15,0.9)
    for x in (-0.72,0.72): m.wheel(x,0.32,-0.85,0.32)
    m.wheel(0,0.32,1.25,0.32); m.ball('#fff2b0',0,0.8,1.38,0.09)
@on(E,'kathmandu_taxi')
def _(m):
    m.box('white',0,0.35,0,1.6,0.65,3.2)
    m.hull('glass',[(x,y,z) for x,y,z in ((-0.79,1,-1.55),(0.79,1,-1.55),(-0.79,1,1.0),(0.79,1,1.0),(-0.7,1.7,-1.45),(0.7,1.7,-1.45),(-0.7,1.7,0.55),(0.7,1.7,0.55))])
    m.box('white',0,1.7,-0.45,1.46,0.1,2.06)
    for x in (-0.76,0.76):
        for z in (-1.45,-0.4,0.6): m.box('white',x,1,z,0.07,0.72,0.09)
    m.box('yellow',0,0.72,0,1.62,0.14,3.22); m.box('yellow',0,1.8,-0.2,0.55,0.2,0.22)
    for x in (-0.8,0.8):
        for z in (-1.05,1.05): m.wheel(x,0.34,z,0.34)
    for x in (-0.55,0.55): m.box('#fff2b0',x,0.75,1.61,0.3,0.14,0.03); m.box('red',x,0.75,-1.61,0.24,0.18,0.03)
    m.box('dark',0,0.4,1.62,1.5,0.16,0.08)
@on(E,'cycle_rickshaw')
def _(m):
    for x,z in ((-0.6,-0.6),(0.6,-0.6),(0,1.2)):
        m.ring('black',0,0,0,0.001,0.001,4) if False else None
        P=[(x,0.45+0.42*np.sin(t),z+0.42*np.cos(t)) for t in np.linspace(0,2*np.pi,25)]
        for a,b in zip(P,P[1:]): m.rod('black',a,b,0.04,6)
        for a in P[::3]: m.rod('metal',(x,0.45,z),a,0.008,4)
    m.box('red',0,0.8,-0.6,1,0.15,0.6); m.box('red',0,0.95,-0.9,1,0.6,0.1)
    for a,b in (((0,0.45,-0.6),(0,0.5,0.4)),((0,0.5,0.4),(0,1.0,0.3)),((0,1.0,0.3),(0,1.1,0.95)),((0,0.5,0.4),(0,1.1,0.95)),((0,1.25,0.95),(0,0.45,1.2))): m.rod('dark',a,b,0.035)
    m.rod('dark',(-0.3,1.25,0.95),(0.3,1.25,0.95),0.025); m.box('black',0,1.02,0.3,0.18,0.06,0.28)
    a=[(1.35+0.75*np.sin(t)*0.9 if False else 0) for t in (0,)]
    P=[(1.55+0.6*np.sin(t),-0.9+0.6*np.cos(t)) for t in np.linspace(-0.3,1.5,7)]
    for i,((y0,z0),(y1,z1)) in enumerate(zip(P,P[1:])): m.hull('blue' if i%2 else 'green',[(x,y,z) for x in (-0.55,0.55) for y,z in ((y0,z0),(y1,z1),(y0+0.04,z0),(y1+0.04,z1))])
    for x in (-0.55,0.55): m.rod('metal',(x,0.95,-0.9),(x,2.1,-0.9),0.02)
@on(E,'delivery_scooter_with_rider')
def _(m):
    for z in (-0.65,0.7): m.wheel(0,0.3,z,0.3)
    m.box('blue',0,0.35,-0.4,0.38,0.4,0.8); m.box('black',0,0.75,-0.35,0.3,0.12,0.75); m.box('dark',0,0.3,0.15,0.34,0.1,0.5)
    m.rod('blue',(0,0.35,0.45),(0,1.1,0.52),0.14); m.rod('dark',(0,0.3,0.7),(0,1.15,0.5),0.04); m.rod('dark',(-0.3,1.15,0.5),(0.3,1.15,0.5),0.025); m.ball('#fff2b0',0,1.02,0.66,0.08)
    for x in (-0.13,0.13):
        m.rod('#31456a',(x,0.92,-0.25),(x,0.85,0.15),0.09); m.rod('#31456a',(x,0.85,0.15),(x,0.4,0.25),0.07)
    m.rod('dark',(0,0.92,-0.28),(0,1.45,-0.08),0.19)
    for x in (-0.22,0.22): m.rod('dark',(x,1.38,-0.1),(x*1.3,1.15,0.48),0.055)
    m.ball('black',0,1.7,0,0.18); m.box('glass',0,1.66,0.16,0.24,0.09,0.04); m.box('black',0,1.0,-0.65,0.55,0.6,0.35); m.box('yellow',0,1.2,-0.83,0.35,0.2,0.02); m.box('#c8e03a',0,1.2,0.08,0.3,0.12,0.04,rx=20)
def peepal(m,shrine=False):
    m.lathe('stone',0,0,0,[(0,0),(1.6,0),(1.6,0.25),(1.3,0.25),(1.3,0.55),(1.05,0.55),(1.05,0.85),(0,0.85)],8)
    m.rod('wood',(0,0.8,0),(0,2.7,0),0.24)
    for a in range(6):
        x,z=1.0*np.cos(a),1.0*np.sin(a*1.0); m.rod('wood',(0,2.2,0),(x,3.2,z),0.09); m.ball('leaf',x,3.4,z,0.62,1,0.75,1)
    m.ball('leaf',0,3.8,0,0.85,1,0.75,1); m.bell(0.6,2.1,0.3,0.45); m.rod('dark',(0.6,2.4,0.3),(0.7,3.0,0.45),0.012)
    if shrine: m.box('stone2',0,0.85,0.55,0.35,0.45,0.2); m.ball('orange',0,1.15,0.68,0.11)
add(E,'pipal_chautara_shrine',peepal,shrine=True)
@on(E,'bus_shelter')
def _(m):
    m.box('concrete',0,0,0,3.4,0.15,1.8)
    for x in (-1.5,1.5):
        for z in (-0.65,0.65): m.cyl('brick2',x,0.15,z,0.055,2.2)
    m.box('brick2',0,2.35,0,3.6,0.09,2,rx=7); m.box('metal',0,0.9,-0.65,2.9,1,0.08); m.box('wood2',0,0.6,-0.3,2,0.1,0.4)
    for x in (-0.8,0.8): m.box('wood',x,0.15,-0.3,0.1,0.45,0.3)
@on(E,'network_billboard')
def _(m):
    for x in (-1.3,1.3): m.cyl('metal',x,0,0,0.09,1.4)
    m.box('dark',0,1.4,0,3.8,2.2,0.15); m.box('blue',0,1.5,0.09,3.6,2,0.02)
    for i,(h) in enumerate((0.5,0.8,0.6,1.1,0.7,0.9,0.45)): m.box('glass',-1.35+i*0.45,1.55,0.11,0.3,h,0.02)
    m.box('white',-0.9,3.0,0.11,1.2,0.2,0.02); m.box('yellow',0.8,3.0,0.11,0.8,0.2,0.02)
@on(E,'metal_footbridge_stairs')
def _(m):
    for k in range(12): m.box('metal',-1.8+k*0.3,k*0.18,0,0.34,0.06,1.2)
    for z in (-0.6,0.6):
        m.rod('dark',(-1.95,0,z),(1.65,2.15,z),0.07); m.rod('metal',(-1.8,0.95,z),(1.5,2.9,z),0.04)
        for k in range(0,12,2): m.rod('metal',(-1.8+k*0.3,k*0.18,z),(-1.8+k*0.3,k*0.18+0.95,z),0.025)
    m.box('metal',2.2,2.1,0,1.2,0.08,1.2); m.cyl('dark',2.6,0,0,0.09,2.1)
@on(E,'prayer_flags_and_lanterns')
def _(m):
    for x in (-2.2,2.2): m.box('concrete',x,0,0,0.5,0.3,0.5); m.cyl('wood',x,0,0,0.06,3.2)
    for base,sag in ((3.1,0.35),(2.7,0.45)):
        xs=np.linspace(-2.2,2.2,20); ys=base-sag*(1-(xs/2.2)**2)
        for i in range(19): m.rod('dark',(xs[i],ys[i],0),(xs[i+1],ys[i+1],0),0.01,4); m.box(['blue','white','red','green','yellow'][i%5],(xs[i]+xs[i+1])/2,(ys[i]+ys[i+1])/2-0.2,0,0.17,0.19,0.015)
    for x in (-2.4,2.4):
        for y in (2.0,2.85): m.ball('red',x,y,0,0.19,1,0.85,1); m.cyl('gold',x,y+0.15,0,0.08,0.05); m.cyl('gold',x,y-0.2,0,0.08,0.05)
@on(E,'electrical_transformer_box')
def _(m):
    m.box('concrete',0,0,0,1.3,0.2,0.8); m.box('metal',0,0.2,0,1.1,1.7,0.6); m.box('dark',0,0.25,0.305,0.02,1.6,0.01)
    m.hull('yellow',[(x,y,z) for x,y in ((-0.45,1.1),(-0.1,1.1),(-0.275,1.45)) for z in (0.3,0.33)]); m.box('black',-0.275,1.17,0.335,0.04,0.17,0.01)
    for y in (0.4,0.5,0.6): m.box('dark',0.27,y,0.305,0.35,0.03,0.01)
# modular ground pieces
@on(E,'road_segment')
def _(m):
    m.box('#3b3c40',0,0,0,4,0.1,8)
    for z in np.arange(-3.3,3.4,1.65): m.box('white',0,0.1,z,0.12,0.01,0.8)
    for x in (-2.1,2.1): m.box('concrete',x,0,0,0.2,0.22,8)
@on(E,'footpath_brick_segment')
def _(m):
    m.box('concrete',0,0,0,2,0.14,4)
    for i,z in enumerate(np.arange(-1.9,2,0.2)):
        for x in np.arange(-0.78,0.8,0.4): m.box('brick' if i%3 else 'brick2',x+(0.1 if i%2 else -0.02),0.14,z,0.38,0.03,0.18)
    for x in (-1.08,1.08): m.box('stone',x,0,0,0.16,0.22,4)
@on(E,'footpath_curb_tactile_drain')
def _(m):
    m.box('stone',0,0,0,2.4,0.25,1.6)
    for x in np.arange(-0.15,0.2,0.1): m.box('yellow',x,0.25,0,0.04,0.02,1.55)
    m.box('black',0,0,1.05,1,0.03,0.45)
    for x in np.arange(-0.45,0.5,0.12): m.box('dark',x,0.03,1.05,0.05,0.04,0.45)
@on(E,'storm_drain_cover')
def _(m):
    m.box('concrete',0,0,0,1.4,0.1,1.8)
    for x in (-0.3,0,0.3): m.box('black',x,0.1,0,0.16,0.01,1); m.box('dark',x+0.15,0.1,0,0.07,0.05,1.1)
@on(E,'roof_tile_module')
def _(m):
    m.hull('tile2',[(x,y,z) for x in (-1.5,1.5) for y,z in ((0,1),(0.1,1),(1,-1),(1.1,-1))])
    for x in np.arange(-1.38,1.4,0.23):
        for k in range(6): m.rod('tile',(x,0.14+k*0.166,1-k*0.333),(x,0.29+k*0.166,0.6-k*0.333),0.08,8)
@on(E,'shutter_door_module')
def _(m):
    m.box('blue',0,0,0,2.4,2.5,0.15); m.box('metal',0,0,0.09,2.1,2.15,0.05)
    for y in np.arange(0.06,2.15,0.11): m.rod('metal',(-1.05,y,0.12),(1.05,y,0.12),0.028,6)
    m.box('blue',0,2.2,0.12,2.55,0.35,0.25)
# ---------- Landmarks ----------
def pagoda(m,tiers=3,shrine=True):
    y=0
    for w in (4.6,4.0,3.4): m.box('stone' if w!=4.0 else 'brick2',0,y,0,w,0.22,w); y+=0.22
    w=2.8
    for t in range(tiers):
        h=1.3 if t==0 else 0.6
        m.box('brick',0,y,0,w,h,w)
        if t==0:
            m.door(0,y,w/2,0.6,0.85); [m.win(x,y+0.3,w/2,0.4,0.5) for x in (-0.95,0.95)]
            for a in np.linspace(-1.6,1.6,5):
                for b in (-1.6,1.6): m.box('wood',a,y,b,0.1,h,0.1)
        else: [m.win(x,y+0.12,w/2,0.3,0.32) for x in (-w/4,0,w/4)]
        y+=h; m.struts(y,w,w,0.5,0.5,step=0.55); m.hip(y,w+1.6,w+1.6,0.75,0.35,0.35)
        y+=0.72; w*=0.68
    m.finial(0,y,0,1.3); m.steps(0,2.45,1.2,4,h=0.165,dp=0.25)
    for x in (-1.0,1.0): m.lion(x,0,2.7,0.85)
add(L,'pagoda_temple_3tier',pagoda)
add(L,'pagoda_temple_shrine_2tier',pagoda,tiers=2)
@on(L,'boudha_style_stupa')
def _(m):
    for w,y in ((5,0),(4.2,0.3),(3.5,0.6)): m.box('white' if y else 'cream',0,y,0,w,0.3,w)
    m.lathe('white',0,0.9,0,[(1.55,0),(1.52,0.5),(1.25,1.05),(0.75,1.4),(0,1.52)],32); m.box('gold',0,2.35,0,1.1,0.8,1.1)
    for a in range(4):
        t=a*np.pi/2; n=np.array((np.sin(t),0,np.cos(t))); r=np.array((np.cos(t),0,-np.sin(t)))
        for s in (-1,1):
            p=n*0.57+r*s*0.25; m.ball('white',p[0],2.82,p[2],0.14,1,0.55,1); q=p+n*0.11; m.ball('blue',q[0],2.82,q[2],0.065)
        p=n*0.58; m.ball('red',p[0],2.58,p[2],0.06)
    y=3.15
    for k in range(13): m.box('gold',0,y,0,0.95-k*0.055,0.09,0.95-k*0.055); y+=0.11
    m.cyl('gold',0,y,0,0.35,0.07); m.finial(0,y+0.07,0,1)
    for a in range(4):
        t=a*np.pi/2+np.pi/4; end=np.array((2.6*np.cos(t),0.95,2.6*np.sin(t))); top=np.array((0,4.7,0))
        m.rod('dark',top,end,0.008,4)
        for i,f in enumerate(np.linspace(0.12,0.92,14)):
            p=top+(end-top)*f; m.box(['blue','white','red','green','yellow'][i%5],p[0],p[1]-0.18,p[2],0.15,0.18,0.02,ry=-np.degrees(t))
@on(L,'votive_chorten')
def _(m):
    for w,y in ((2,0),(1.6,0.2)): m.box('white',0,y,0,w,0.2,w)
    m.lathe('white',0,0.4,0,[(0.7,0),(0.68,0.3),(0.45,0.65),(0,0.75)],24); m.box('gold',0,1.1,0,0.45,0.3,0.45)
    for k in range(7): m.cyl('gold',0,1.4+k*0.1,0,0.24-k*0.025,0.07)
    m.finial(0,2.1,0,0.55)
    for x in np.linspace(-0.8,0.8,5): m.cyl('gold',x,0.2,0.9,0.07,0.22)
@on(L,'stone_chaitya')
def _(m):
    for w,y in ((1.4,0),(1.1,0.2)): m.box('stone2',0,y,0,w,0.2,w)
    m.box('stone',0,0.4,0,0.8,0.9,0.8)
    for x,z in ((0,0.41),(0,-0.41),(0.41,0),(-0.41,0)): m.box('stone2',x,0.55,z,0.4 if not x else 0.04,0.6,0.4 if not z else 0.04); m.ball('stone',x*1.08,0.75,z*1.08,0.14); m.ball('stone',x*1.08,0.98,z*1.08,0.09)
    m.box('stone2',0,1.3,0,1,0.12,1); m.ball('stone',0,1.6,0,0.36,1,0.85,1); m.hip(1.86,0.8,0.8,0.28,0.4,0.4,c='brick'); m.finial(0,2.1,0,0.5)
@on(L,'roadside_shrine_nandi')
def _(m):
    m.box('stone',0,0,0,2.4,0.2,1.8); m.box('brick',-0.45,0.2,-0.4,1.1,0.2,0.8)
    for x in (-0.9,0): m.box('brick',x,0.4,-0.4,0.2,0.9,0.7)
    m.box('dark',-0.45,0.4,-0.7,0.7,0.9,0.1); m.hip(1.3,1.5,1.1,0.6,0.15,0.15,-0.45,-0.4); m.finial(-0.45,1.9,-0.4,0.45)
    m.lathe('stone2',-0.45,0.4,-0.3,[(0,0),(0.24,0),(0.28,0.1),(0.11,0.14),(0.1,0.4),(0,0.46)])
    m.box('stone2',0.65,0.2,0.2,0.7,0.12,0.9); m.ball('dark',0.65,0.55,0.15,0.26,1,0.85,1.4); m.ball('dark',0.65,0.82,0.55,0.17); m.ball('dark',0.65,0.75,0.05,0.14)
    for x in (0.55,0.75): m.rod('gold',(x,0.92,0.55),(x+(x-0.65)*0.8,1.08,0.55),0.025)
    for t in np.linspace(0,2*np.pi,20): m.ball('orange',0.65+0.2*np.cos(t),0.66+0.09*np.sin(t),0.52,0.035)
def bellpost(m,brick=False):
    m.box('stone',0,0,0,2.6,0.2,0.8)
    for x in (-0.95,0.95):
        m.box('stone2',x,0.2,0,0.45,0.3,0.45); m.box('brick' if brick else 'stone',x,0.5,0,0.28,1.9,0.28); m.box('stone2',x,2.4,0,0.45,0.18,0.45)
    m.box('brick' if brick else 'wood',0,2.58,0,2.5,0.25,0.35); m.bell(0,1.45,0,1.5); m.rod('dark',(0,2.45,0),(0,2.6,0),0.05)
add(L,'temple_bell_stone_pillars',bellpost)
add(L,'temple_bell_brick_arch',bellpost,brick=True)
@on(L,'stone_pillar_gilded_finial')
def _(m):
    m.box('stone2',0,0,0,0.9,0.2,0.9); m.box('stone',0,0.2,0,0.65,0.2,0.65); m.cyl('stone',0,0.4,0,0.17,2.6,8); m.lathe('stone2',0,3,0,[(0.17,0),(0.34,0.2),(0.3,0.28),(0,0.28)],12); m.finial(0,3.28,0,0.9)
@on(L,'garuda_pillar')
def _(m):
    m.box('stone2',0,0,0,1,0.25,1); m.cyl('stone',0,0.25,0,0.2,2.2,8); m.lathe('stone2',0,2.45,0,[(0.2,0),(0.42,0.22),(0,0.22)],14)
    m.ball('gold',0,2.95,0,0.24,1,1.2,0.85); m.ball('gold',0,3.35,0.04,0.16); m.finial(0,3.45,0,0.45); m.rod('gold',(0,3.33,0.17),(0,3.27,0.3),0.04)
    for s in (-1,1):
        m.hull('gold',[(s*x,y,z) for x,y in ((0.2,2.8),(0.2,3.2),(0.75,3.55),(0.65,2.95)) for z in (-0.14,-0.06)]); m.rod('gold',(s*0.2,3.05,0.05),(0,2.95,0.27),0.055)
@on(L,'guardian_lion_pair')
def _(m):
    for w,y in ((3,0),(2.6,0.2),(2.3,0.4)): m.box('stone' if y!=0.2 else 'stone2',0,y,0,w,0.2,w*0.5)
    for x in (-0.65,0.65): m.lion(x,0.6,0,1.3)
@on(L,'chariot_wheel_machhindranath')
def _(m):
    m.ring('wood',0,1.5,0,1.35,0.16,32); m.ring('gold',0,1.5,0.14,1.35,0.03,32); m.ring('wood2',0,1.5,0,1.05,0.07,28)
    for a in np.arange(8)*np.pi/4: m.rod('wood2',(0,1.5,0),(1.3*np.cos(a),1.5+1.3*np.sin(a),0),0.09); m.ball('gold',1.35*np.cos(a),1.5+1.35*np.sin(a),0.17,0.07)
    m.rod('wood',(0,1.5,-0.2),(0,1.5,0.3),0.34,16); m.ball('gold',0,1.5,0.32,0.17); m.box('stone',0,0,0,1.2,0.12,0.6)
@on(L,'dabu_stepped_platform')
def _(m):
    for w,y,h,c in ((4,0,0.22,'stone2'),(3.4,0.22,0.22,'stone'),(2.8,0.44,0.22,'stone2')): m.box(c,0,y,0,w,h,w*0.65)
    for x in (-1,-0.33,0.33,1): m.box('stone',x,0.66,0.6,0.2,0.5,0.2); m.box('stone',x,0.66,-0.6,0.2,0.5,0.2)
    m.box('white',0,1.16,0,2.7,0.16,1.7); m.box('stone',0,1.32,0,2.9,0.1,1.9)
@on(L,'brass_butter_lamp_stand')
def _(m):
    m.lathe('gold',0,0,0,[(0,0),(0.55,0),(0.5,0.1),(0.15,0.2),(0.09,0.6),(0.15,0.68),(0.07,0.75),(0.07,1.7),(0,1.7)])
    for y,r in ((0.8,0.5),(1.15,0.38),(1.45,0.28)):
        m.lathe('gold',0,y,0,[(0,0),(r,0.04),(r,0.09),(0,0.06)])
        for t in np.arange(10)*2*np.pi/10: m.ball('#ffcf4a',r*np.cos(t),y+0.14,r*np.sin(t),0.035,1,1.8,1)
    m.finial(0,1.7,0,0.7)
@on(L,'gilded_torana_shrine')
def _(m):
    m.box('gold',0,0,0,3,0.15,0.6)
    for x in (-0.6,0.6): m.cyl('gold',x,0.15,0,0.12,1.3)
    m.ring('gold',0,1.45,0,0.6,0.15); m.ring('gold',0,1.45,-0.05,0.85,0.07); m.finial(0,2.2,0,0.8); m.ball('gold',0,2.2,0.1,0.2,1,1,0.4)
    m.ball('gold',0,0.55,0.1,0.35,1,1.1,0.8); m.ball('gold',0,1.05,0.15,0.22)
    for x in (-1.2,1.2): m.lathe('gold',x,0.15,0,[(0,0),(0.26,0),(0.12,0.35),(0.2,0.55),(0.06,0.75),(0,1.0)],12)
@on(L,'mandala_stone_platform')
def _(m):
    m.lathe('stone',0,0,0,[(0,0),(1.8,0),(1.8,0.35),(1.65,0.4),(0,0.4)],40)
    for r in (1.45,0.95): 
        for t in np.linspace(0,2*np.pi,int(r*22),endpoint=False): m.ball('stone2',r*np.cos(t),0.41,r*np.sin(t),0.09,1,0.4,1)
    m.box('stone2',0,0.4,0,0.9,0.04,0.9,ry=45); m.box('stone',0,0.42,0,0.6,0.05,0.6); m.ball('stone2',0,0.47,0,0.18,1,0.4,1)
@on(L,'ganesh_street_shrine')
def _(m):
    m.box('stone',0,0,0,1.7,0.2,1.3); m.box('white',0,0.2,-0.35,1.3,1.5,0.3)
    for x in (-0.55,0.55): m.box('white',x,0.2,0,0.22,1.3,0.6)
    m.box('red',0,0.2,-0.19,0.88,1.2,0.02); m.box('white',0,1.5,0,1.5,0.2,0.85); m.hip(1.7,1.6,1,0.5,0.2,0.2,c='stone'); m.finial(0,2.2,0,0.45)
    m.ball('orange',0,0.55,0,0.28,1,1,0.8); m.ball('orange',0,0.95,0.03,0.2)
    for s in (-1,1): m.ball('orange',s*0.24,0.98,0,0.13,0.9,1.2,0.3)
    m.rod('orange',(0,0.92,0.2),(0.03,0.68,0.28),0.06); m.rod('orange',(0.03,0.68,0.28),(0.14,0.66,0.25),0.05); m.finial(0,1.1,0.03,0.3)
@on(L,'mani_prayer_wheel_wall')
def _(m):
    m.box('stone',0,0,0,3.8,0.3,0.9); m.box('brick',0,0.3,-0.3,3.6,1.3,0.2)
    for x in np.linspace(-1.35,1.35,6):
        m.cyl('gold',x,0.6,0.1,0.18,0.75); m.cyl('red',x,0.85,0.1,0.19,0.22); m.cyl('dark',x,0.3,0.1,0.02,1.35)
    for x in (-1.8,1.8): m.box('wood',x,0.3,0.1,0.14,1.35,0.14)
    m.box('wood',0,1.62,0,3.8,0.12,0.6); m.hip(1.74,4.2,1.1,0.35,0.95,0.15,c='metal')
def spout(m,wall=True):
    m.box('stone2',0,0,0,2.8,0.2,2)
    if wall: m.box('stone',0,0.2,-0.6,2.6,1.6,0.4); [m.box('stone2',0,y,-0.39,2.6,0.02,0.01) for y in np.arange(0.5,1.8,0.3)]
    for x in (-1.2,1.2): m.box('stone',x,0.2,0.2,0.3,0.45,1.2)
    m.box('stone',0,0.2,0.75,2.4,0.3,0.2); m.ball('stone',0,1.2,-0.36,0.42,1,1,0.45); m.ring('stone2',0,1.2,-0.22,0.4,0.07,18)
    m.rod('gold',(0,1.1,-0.3),(0,0.98,0.15),0.09); m.rod('water',(0,0.96,0.17),(0,0.25,0.3),0.03); m.box('water',0,0.2,0.1,2.1,0.05,1.1)
    m.ball('leaf',-1.15,0.65,0.3,0.12,1,0.3,2)
add(L,'dhunge_dhara_stone_spout',spout)
