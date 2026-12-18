"""Editable schematic solids. Axes are Blender X breadth, Z height, Y depth."""
import math
MAT={'concrete':'#a99e90','cap':'#cec1af','shadow':'#777269','copper':'#996953',
     'deck':'#353b38','green':'#4cffa9','soft':'#6d8a7b','glass':'#526b64',
     'pale':'#e0d0b5','figure':'#cba58b','void':'#192522'}
SHAPES=[]
def solid(name,points,faces,mat,group='interior'):
    SHAPES.append((name,points,faces,mat,group))
def box(name,x,y,z,w,d,h,mat,group='interior',angle=0):
    c,s=math.cos(angle),math.sin(angle)
    points=[(x+c*i*w/2-s*j*d/2,y+s*i*w/2+c*j*d/2,z+k*h/2)
            for k in (-1,1) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    solid(name,points,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat,group)
def wedge(name,x0,x1,y0,y1,z0,z1,z2,z3,m,group='roof'):
    points=[(x0,y0,z0),(x1,y0,z1),(x1,y1,z1),(x0,y1,z0),
            (x0,y0,z2),(x1,y0,z3),(x1,y1,z3),(x0,y1,z2)]
    solid(name,points,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],m,group)
def circle(name,x,y,z,r,h,m,group='interior',segments=16):
    p=[(x+r*math.cos(a*2*math.pi/segments),y+r*math.sin(a*2*math.pi/segments),z+v)
       for v in (0,h) for a in range(segments)]
    f=[tuple(reversed(range(segments))),tuple(range(segments,segments*2))]
    f += [(i,(i+1)%segments,(i+1)%segments+segments,i+segments) for i in range(segments)]
    solid(name,p,f,m,group)
def ring(name, r, width, z, height, start, end):
    # Audience wraps the raised lectern, with clear breaks at the central aisle.
    cy=1.55
    ps=[]
    for level in (z,z+height):
        for rr in (r-width/2,r+width/2):
            ps += [(rr*math.sin(math.radians(a)),cy-rr*math.cos(math.radians(a)),level)
                   for a in [start+(end-start)*i/12 for i in range(13)]]
    def idx(z,r,a): return z*26+r*13+a
    faces=[]
    for i in range(12):
        j=i+1
        faces += [(idx(0,0,j),idx(0,1,j),idx(0,1,i),idx(0,0,i)),
                  (idx(1,0,i),idx(1,1,i),idx(1,1,j),idx(1,0,j)),
                  (idx(0,0,i),idx(1,0,i),idx(1,0,j),idx(0,0,j)),
                  (idx(0,1,j),idx(1,1,j),idx(1,1,i),idx(0,1,i))]
    faces += [(0,13,39,26),(12,38,51,25)]
    solid(name,ps,faces,'cap')
def panel(name,x,y,z,w,angle=0):
    box(name+'_frame',x,y,z,w,.10,.52,'copper',angle=angle)
    box(name+'_display',x,y-.064,z,w*.88,.023,.40,'glass',angle=angle)
    for i,height in enumerate((.09,.16,.12)):
        box(name+f'_bar{i}',x+(i-1)*w*.21,y-.082,z-.16+height/2,w*.12,.016,height,'green',angle=angle)
def person(name,x,y,z,seat=False):
    h=.97 if seat else 1.24
    circle(name+'_torso',x,y,z+h*.44,.15,h*.36,'figure','people',10)
    circle(name+'_head',x,y,z+h*.82,.116,.23,'pale','people',10)
    for k in (-1,1):
        box(name+f'_arm{k}',x+k*.18,y,z+h*.53,.09,.12,h*.32,'figure','people',angle=k*.10)
        box(name+f'_leg{k}',x+k*.073,y,z+h*.21,.11,.13,h*.42,'void','people')
# shell / structure
box('Foundation',0,0,.16,8.8,7.6,.32,'concrete','structure')
box('Inset_work_floor',0,0,.35,7.96,6.55,.06,'deck')
box('Rear_mass',0,3.54,2.08,8.1,.46,3.42,'concrete','shell')
box('Rear_reveal',0,3.292,2.06,7.2,.042,2.79,'shadow','shell')
for s in (-1,1):
    wing='Left' if s<0 else 'Right'
    x0,x1=(3.00,4.36) if s>0 else (-4.36,-3.00)
    zs=(5.22,3.83) if s>0 else (3.83,5.22)
    wedge(wing+'_sloped_roof',x0,x1,-3.35,3.64,zs[0]-.23,zs[1]-.23,*zs,'concrete')
    # Two open reinforced bays leave the exact mid-bay port visible.
    for y in (-2.95,1.33,3.16):
        box(wing+f'_buttress_{y}',s*4.02,y,2.00,.52,.36,3.51,'concrete','shell')
    box(wing+'_structural_reveal',s*3.35,1.35,3.87,.11,3.7,.08,'copper','roof')
    box(wing+'_mint_wayfinding',s*2.99,.42,4.86,.036,5.52,.052,'green','roof')
    box(wing+'_glazing',s*3.86,2.33,2.17,.041,1.38,1.45,'glass','shell')
box('Roof_crown',0,2.46,5.20,6.00,2.20,.40,'cap','roof')
box('Crown_copper_return',0,1.33,5.13,5.98,.07,.08,'copper','roof')
box('Upper_glazing_band',0,2.82,4.68,6.05,.052,.70,'glass','shell')
box('Crown_bearing',0,2.86,4.26,6.06,.33,.25,'concrete','shell')
# Stage and tiered seating, split by an uninterrupted axial approach.
box('Hearing_dais',0,1.31,.51,4.15,1.78,.27,'cap')
box('Center_aisle',0,-1.73,.398,.86,3.82,.012,'soft')
for r,z in ((1.44,.36),(2.35,.43),(3.24,.55),(4.13,.68)):
    for a,b in ((-61,-13),(13,61)): ring(f'Tier_{r}_{a}',r,.58,z,.16,a,b)
# A shared stage with two context-specific faces plus physically separated controls.
box('Central_moderator_lectern_base',0,1.03,.90,.55,.51,.64,'copper')
box('Central_moderator_lectern_surface',0,.99,1.24,.84,.58,.10,'deck')
box('Disagreement_table',-1.52,.92,1.12,1.52,.53,.10,'deck')
box('Disagreement_table_foot',-1.52,.92,.84,1.42,.13,.44,'copper')
panel('Assumptions_panel',-1.93,.81,1.52,.65)
panel('Replies_panel',-1.12,.81,1.52,.65)
panel('Acceptable_test_board',-2.88,2.47,2.11,1.31)
panel('Minority_position_retention',-2.89,2.47,1.29,1.08)
box('Hearing_controls_counter',1.60,.95,1.11,1.66,.56,.10,'deck')
box('Hearing_controls_foot',1.60,.95,.84,1.49,.14,.44,'copper')
panel('Separate_participant_record',1.15,.81,1.52,.65)
panel('Separate_vote_record',2.03,.81,1.52,.65)
box('Restricted_case_card_counter',3.02,1.81,.92,1.04,.49,.10,'deck')
panel('Opt_in_case_card',3.02,1.85,1.25,.88)
box('Case_card_disclosure_baffle',3.45,1.54,1.41,.082,.95,1.56,'concrete')
panel('Ruling_display',1.50,2.43,2.03,1.66)
box('Precedent_archive',2.74,2.77,.95,1.21,.38,.95,'copper')
for i in range(3): box(f'Precedent_drawer_{i}',2.74,2.56,.69+i*.25,1.12,.037,.18,'deck')
box('Resources_maintenance_access',-3.18,2.96,1.01,.74,.35,1.20,'copper')
box('Stewardship_monitor',0,2.74,1.06,.90,.30,.60,'glass')
for s in (-1,1):
    x=s*2.10
    box(f'Plea_station_{s}',x,-.07,.85,.62,.40,.82,'copper')
    box(f'Plea_surface_{s}',x,-.07,1.27,.76,.48,.071,'deck')
for n,x,y,z,seat in [('moderator',0,1.50,.65,False),('advocate_left',-2.1,.28,.38,False),
                    ('advocate_right',2.1,.28,.38,False),('decision_owner',-1.65,1.34,.65,False),
                    ('audience1',-1.70,-1.00,.60,True),('audience2',1.59,-1.06,.60,True),
                    ('audience3',-1.20,-2.25,.84,True),('audience4',1.69,-2.23,.84,True)]:
    person(n,x,y,z,seat)
