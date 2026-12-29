#!/usr/bin/env python3
# Vima launch v3: music first, bot crew editor visible making the film.
import math, os, random, struct, wave
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance
W,H,FPS,DUR=1080,1920,30,20; N=FPS*DUR; random.seed(11)
ROOT='/home/hatch/workspace/vima-cycles/launch-v3/clips'; OUT='/home/hatch/workspace/vima-cycles/launch-v3/frames'; os.makedirs(OUT,exist_ok=True)
FB='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; FR='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FM='/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
def F(s,b=True): return ImageFont.truetype(FB if b else FR,s)
def M(s): return ImageFont.truetype(FM,s)
PUR=(124,92,255); LIL=(201,188,255); BG=(7,6,11); WH=(245,245,250); MUT=(170,168,190); GRN=(56,242,166)
clips={n:sorted(os.listdir(f'{ROOT}/{n}')) for n in os.listdir(ROOT)}
def clip(name,t,w,h):
    fs=clips[name]; im=Image.open(f'{ROOT}/{name}/{fs[int(t*FPS)%len(fs)]}').convert('RGB')
    s=max(w/im.width,h/im.height); im=im.resize((int(im.width*s+1),int(im.height*s+1)),Image.LANCZOS)
    return im.crop(((im.width-w)//2,(im.height-h)//2,(im.width-w)//2+w,(im.height-h)//2+h))
def ease(x): x=max(0,min(1,x)); return 1-(1-x)**3
def rr(d,b,r,**k): d.rounded_rectangle(b,radius=r,**k)
def tx(d,xy,s,f,fill=WH,anchor='mm'): d.multiline_text(xy,s,font=f,fill=fill,anchor=anchor,align='center',spacing=8)
def bg(t):
    im=Image.new('RGB',(W,H),BG); d=ImageDraw.Draw(im,'RGBA')
    cx,cy=540+int(160*math.sin(t*.6)),720+int(110*math.cos(t*.5))
    for r in range(640,0,-40): d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(90,60,220,int(28*(1-r/640))))
    for i in range(80):
        x=(i*173+int(t*22*(1+i%5)))%W; y=(i*311+int(t*12))%H; d.ellipse([x,y,x+3,y+3],fill=(180,170,255,80))
    return im
def card(im,name,t,box,r=34):
    x0,y0,x1,y1=box; w,h=x1-x0,y1-y0; c=clip(name,t,w,h)
    m=Image.new('L',(w,h),0); ImageDraw.Draw(m).rounded_rectangle([0,0,w,h],radius=r,fill=255)
    im.paste(c,(x0,y0),m); d=ImageDraw.Draw(im,'RGBA'); d.rounded_rectangle(box,radius=r,outline=PUR+(230,),width=3); return im
def eq(d,t,y=1810):
    for i in range(36):
        h=12+46*abs(math.sin(t*8+i*.7))*(.35+.65*abs(math.sin(t*2.2))); x=140+i*23
        d.rounded_rectangle([x,y-h,x+10,y+h],radius=5,fill=PUR+(165,))
def bot(d,x,y,name,job,icon,state,t):
    bob=int(6*math.sin(t*5+x)) if state=='active' else 0
    col=PUR if state!='wait' else (70,64,105)
    rr(d,[x,y+bob,x+390,y+132+bob],28,fill=(18,16,38,242),outline=col+(255,),width=3 if state=='active' else 1)
    d.ellipse([x+22,y+28+bob,x+98,y+104+bob],fill=col+(255,)); tx(d,(x+60,y+66+bob),icon,F(42))
    d.ellipse([x+84,y+88+bob,x+106,y+110+bob],fill=(GRN if state=='active' else PUR if state=='done' else (90,85,120))+(255,))
    tx(d,(x+122,y+48+bob),name,F(36),WH,'lm'); tx(d,(x+122,y+92+bob),job,F(27,False),MUT,'lm')
    if state=='done': tx(d,(x+352,y+66+bob),'✓',F(40),GRN)
    if state=='active': tx(d,(x+352,y+66+bob),'•••',F(34),LIL)

for fi in range(int(os.environ.get('START',0)),int(os.environ.get('END',N))):
    t=fi/FPS; beat=math.exp(-((t*2)%1)*6)
    if t<2: # hook on beat
        im=clip('porsche',t+1,W,H); im=ImageEnhance.Brightness(im).enhance(.55)
        d=ImageDraw.Draw(im,'RGBA'); d.rectangle([0,0,W,H],fill=(7,6,11,70))
        tx(d,(540,760),'one prompt.',F(122)); 
        if t>.9: tx(d,(540,900),'a whole crew.',F(122),LIL)
        for k in range(3):
            r=90+((t*180+k*170)%510); d.ellipse([540-r,760-r,540+r,760+r],outline=PUR+(max(0,170-int(r*.3)),),width=4)
    elif t<5: # prompt typing
        lt=t-2; im=bg(t); d=ImageDraw.Draw(im,'RGBA')
        tx(d,(540,330),'tell it once',F(96)); tx(d,(540,440),'bots do the rest',F(54,False),MUT)
        rr(d,[80,650,1000,900],44,fill=(16,15,30,245),outline=PUR+(220,),width=3)
        prompt='make a car reel\nthat stops thumbs'; shown=prompt[:int(lt*15)]
        d.multiline_text((135,705),shown,font=F(56,False),fill=WH,spacing=10)
        if int(t*2)%2==0:
            lines=shown.split('\n'); cx=135+d.textlength(lines[-1],font=F(56,False))+8
            d.rectangle([cx,705+(len(lines)-1)*76,cx+6,765+(len(lines)-1)*76],fill=PUR)
        sp=ease((lt-2.2)/.4); d.ellipse([900-62*sp,1060-62*sp,900+62*sp,1060+62*sp],fill=PUR)
        if sp>.6: tx(d,(900,1056),'↑',F(68))
        for i in range(min(int(lt*15),24)):
            x=140+i*34; d.ellipse([x,1240,x+13,1253],fill=LIL+(220,))
    elif t<11: # BOT CREW EDITOR, hero scene
        lt=t-5; im=bg(t); d=ImageDraw.Draw(im,'RGBA')
        tx(d,(540,215),'watch them make it',F(84))
        # program monitor
        im=card(im,'porsche',lt+2,[110,330,970,930],36); d=ImageDraw.Draw(im,'RGBA')
        d.rectangle([110,820,970,930],fill=(0,0,0,150))
        stages=['Director reads it','Caster locks frame','Camera moves','Engine films','Judge scores','Editor cuts beat']
        si=min(5,int(lt)); tx(d,(150,875),stages[si],F(42),WH,'lm')
        tx(d,(930,875),'LIVE',M(34),GRN,'rm')
        # scan line
        y=330+int((lt%1)*600); d.rectangle([110,y,970,y+5],fill=LIL+(180,))
        bots=[('Director','reads idea','◉'),('Caster','locks frame','◎'),('Camera','moves shot','▣'),('Engine','films take','⬢'),('Judge','scores take','✓'),('Editor','cuts beat','✂')]
        for i,(nm,job,ic) in enumerate(bots):
            x=80+(i%2)*480; y=985+(i//2)*155
            state='active' if i==si else 'done' if i<si else 'wait'
            pop=ease((lt-i*.18)/.45)
            if pop>.05: bot(d,x,y,nm,job,ic,state,t)
        # timeline
        rr(d,[70,1480,1010,1690],28,fill=(10,9,24,245),outline=(60,50,120,255),width=2)
        for i,lab in enumerate(['Hook','Cast','Film','Judge','Loop']):
            x=115+i*172; on=i<=si
            rr(d,[x,1525,x+155,1585],14,fill=(PUR if on else (30,27,55))+(255,))
            tx(d,(x+77,1555),lab,F(28),WH)
        for i in range(64):
            x=115+i*13; h=14+34*abs(math.sin(i*1.7)); d.rectangle([x,1645-h/2,x+6,1645+h/2],fill=(56,200,242,220))
        px=115+int(860*min(1,lt/6)); d.line([px,1500,px,1675],fill=(255,56,96,255),width=4)
        d.polygon([(px-10,1500),(px+10,1500),(px,1520)],fill=(255,56,96,255))
    elif t<15.5: # possibilities montage music cuts
        lt=t-11; im=clip('montage',lt,W,H); d=ImageDraw.Draw(im,'RGBA')
        if lt<.9: tx(d,(540,300),'possibilities',F(100))
        if (lt%1.125)<.16: d.rectangle([0,0,W,H],fill=PUR+(70,))
        d.rectangle([0,1510,W,1780],fill=(5,4,12,235))
        tx(d,(90,1660),'film. reel. ad. ugc.',F(66),WH,'lm')
    elif t<17.5: # judge + timeline
        lt=t-15.5; im=bg(t); im=card(im,'c63',lt,[90,360,520,1130]); im=card(im,'porsche',lt+3,[560,360,990,1130])
        d=ImageDraw.Draw(im,'RGBA'); tx(d,(540,235),'weak takes reroll',F(82))
        rr(d,[90,1240,990,1430],36,fill=(13,12,28,245),outline=PUR+(220,),width=3)
        score=int(25+65*ease(lt/1.6)); tx(d,(150,1335),'JUDGE',M(42),LIL,'lm'); tx(d,(930,1335),str(score),F(104),WH,'rm')
        rr(d,[90,1520,990,1590],20,fill=(32,29,58,255)); rr(d,[90,1520,90+900*min(1,lt/2),1590],20,fill=PUR+(255,))
        tx(d,(540,1700),'best take wins',F(62),LIL)
    else: # logo
        lt=t-17.5; im=bg(t); d=ImageDraw.Draw(im,'RGBA')
        for k in range(3):
            r=120+((lt*170+k*180)%540); d.ellipse([540-r,850-r,540+r,850+r],outline=PUR+(max(0,170-int(r*.28)),),width=4)
        word='vima'; f=F(252); widths=[d.textlength(c,font=f) for c in word]; x=540-sum(widths)/2
        for i,c in enumerate(word):
            rise=int(60*(1-ease((lt-i*.14)/.6))); d.text((x,730+rise),c,font=f,fill=WH,anchor='lm')
            if c=='i': d.ellipse([x+widths[i]/2-30,582+rise,x+widths[i]/2+30,642+rise],fill=PUR)
            x+=widths[i]
        if lt>.9:
            tx(d,(540,1090),'One prompt. Every engine.',F(64),(220,212,255))
            tx(d,(540,1200),'vima1.vercel.app',M(50),MUT)
    d=ImageDraw.Draw(im,'RGBA'); eq(d,t)
    # vignette + grain
    v=Image.new('L',(W,H),0); ImageDraw.Draw(v).ellipse([-W*.35,-H*.2,W*1.35,H*1.2],fill=255)
    im=Image.composite(im,Image.new('RGB',(W,H),(0,0,0)),v.filter(ImageFilter.GaussianBlur(180)))
    n=Image.effect_noise((270,480),26).convert('L').resize((W,H)); im=Image.blend(im,Image.merge('RGB',(n,n,n)),.04)
    im.save(f'{OUT}/{fi:04d}.jpg',quality=90)
    if fi%150==0: print(fi)
# music: 120bpm kick/hat/bass/chords, risers, ticks, logo chime. Every sound visualized in film.
sr=44100; samples=[0.0]*(sr*DUR)
def add(start,fn,length,amp=1):
    s=int(start*sr)
    for i in range(int(length*sr)):
        if 0<=s+i<len(samples): samples[s+i]+=amp*fn(i/sr)
notes=[82.4,82.4,98,73.4]
for bi in range(DUR*2):
    bt=bi*.5
    add(bt,lambda x:math.sin(2*math.pi*(55+75*math.exp(-x*30))*x)*math.exp(-x*9),.35,.9)
    add(bt+.25,lambda x:(random.random()*2-1)*math.exp(-x*90),.06,.2)
    if bi%2==0: add(bt,lambda x,f=notes[(bi//2)%4]:math.sin(2*math.pi*f*x)*math.exp(-x*3.5),.48,.36)
    if bi%4==2: add(bt,lambda x:(random.random()*2-1)*math.exp(-x*28),.16,.16)
for cut in [2,5,6,7,8,9,10,11,12.1,13.25,14.4,15.5,17.5]:
    add(cut-.16,lambda x:(random.random()*2-1)*(x/.16)**2*.5,.16,.32)
for i in range(32): add(2.15+i/15,lambda x:math.sin(2*math.pi*1800*x)*math.exp(-x*160),.04,.11)
for i,fq in enumerate([659,880,1318]): add(18.4+i*.16,lambda x,f=fq:math.sin(2*math.pi*f*x)*math.exp(-x*3),.9,.28)
mx=max(abs(s) for s in samples) or 1
with wave.open('/home/hatch/workspace/vima-cycles/launch-v3/audio.wav','wb') as wf:
    wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(sr)
    wf.writeframes(b''.join(struct.pack('<h',int(max(-1,min(1,s/mx*.92))*32767)) for s in samples))
print('done')
