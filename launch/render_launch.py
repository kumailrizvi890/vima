#!/usr/bin/env python3
import math, os, subprocess, wave, struct
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

W,H,FPS,DUR=1080,1920,30,19.0
BG=(7,6,11); CARD=(18,17,24); PUR=(124,92,255); DEEP=(76,47,179); TXT=(245,245,250); MUT=(163,163,175)
FB='/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'; FR='/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'; FM='/usr/share/fonts/truetype/noto/NotoSans-Medium.ttf'
def font(p,s): return ImageFont.truetype(p,int(s))
def ease(x): x=max(0,min(1,x)); return 1-(1-x)**3
def clamp(x): return max(0,min(1,x))
def lerp(a,b,x): return a+(b-a)*x
ROOT='/home/hatch/workspace/motionfield'
imgs={}
for n in ['seattle','tokyo','mountain','concert']:
    imgs[n]=Image.open(f'{ROOT}/public/hero/{n}.jpg').convert('RGB')

def cover(im,w,h):
    return ImageOps.fit(im,(int(w),int(h)),Image.LANCZOS)
def rr(d,box,r,fill=None,outline=None,width=1):
    if box[2]-box[0]<4 or box[3]-box[1]<4: return
    r=max(0,min(r,(box[2]-box[0])/2-2,(box[3]-box[1])/2-2))
    d.rounded_rectangle(box,radius=r,fill=fill,outline=outline,width=width)
def text(d,xy,s,f,fill=TXT,anchor='mm'):
    d.text(xy,s,font=f,fill=fill,anchor=anchor)
def paste_card(base,im,cx,cy,w,h,r=36,alpha=255):
    w,h=int(w),int(h)
    if w<10 or h<10: return
    c=cover(im,w,h).convert('RGBA')
    mask=Image.new('L',(w,h),0); ImageDraw.Draw(mask).rounded_rectangle([0,0,w,h],radius=r,fill=alpha)
    base.paste(c,(int(cx-w/2),int(cy-h/2)),mask)
    ImageDraw.Draw(base).rounded_rectangle([cx-w/2,cy-h/2,cx+w/2,cy+h/2],radius=r,outline=(255,255,255,60),width=2)

def logo(d,cx,cy,scale,prog=1.0):
    # lowercase vima, purple i dot, drawn with text + stem/dot like app/logo.js
    f=font(FB,150*scale)
    # measure v + i stem + ma
    vw=d.textlength('v',font=f); maw=d.textlength('ma',font=f); iw=34*scale
    total=vw+iw+maw; x=cx-total/2; y=cy
    a=int(255*clamp(prog*1.4))
    d.text((x,y),'v',font=f,fill=TXT+(a,),anchor='lm')
    sx=x+vw+8*scale
    d.rounded_rectangle([sx,y-8*scale,sx+18*scale,y+52*scale],radius=6*scale,fill=TXT+(a,))
    # dot pops with overshoot
    dp=ease(clamp((prog-0.35)/0.4)); r=(13*scale)*(0.5+0.7*dp)
    if dp>0: d.ellipse([sx+9*scale-r,y-52*scale-r,sx+9*scale+r,y-52*scale+r],fill=PUR+(255,))
    d.text((sx+iw,y),'ma',font=f,fill=TXT+(a,),anchor='lm')

def frame(t):
    im=Image.new('RGBA',(W,H),BG+(255,))
    # purple glow blobs
    glow=Image.new('RGBA',(W,H),(0,0,0,0)); gd=ImageDraw.Draw(glow)
    pulse=0.5+0.5*math.sin(t*math.pi*2*2)  # 120bpm beat
    gd.ellipse([-350,-250,650,750],fill=(76,47,179,int(70+30*pulse)))
    gd.ellipse([550,1250,1450,2150],fill=(124,92,255,int(45+25*pulse)))
    im.alpha_composite(glow.resize((270,480)).filter(ImageFilter.GaussianBlur(40)).resize((W,H)))
    d=ImageDraw.Draw(im,'RGBA')
    # equalizer: every beat visualized
    for i in range(24):
        bh=18+70*abs(math.sin(t*12.56+i*0.7))*(0.4+0.6*pulse)
        x=90+i*39
        d.rounded_rectangle([x,H-70-bh,x+16,H-70],radius=8,fill=(124,92,255,110))
    # scene logic
    if t<3.2:  # hook + prompt typing
        p=ease(t/0.6)
        text(d,(W/2,520-40*(1-p)),'one prompt.',font(FB,118),fill=TXT+(int(255*p),))
        text(d,(W/2,640),'watch it become a reel',font(FR,44),fill=MUT+(int(255*ease((t-0.5)/0.6)),))
        # prompt bar
        bw=880*ease((t-0.7)/0.7)
        if bw>50:
            rr(d,[W/2-bw/2,860,W/2+bw/2,1010],42,fill=CARD+(235,),outline=(124,92,255,160),width=3)
            prompt='make a car reel that stops thumbs'
            n=int(len(prompt)*clamp((t-1.2)/1.5))
            s=prompt[:n]+('|' if int(t*2)%2==0 and n<len(prompt) else '')
            text(d,(W/2-390,935),s,font(FM,40),anchor='lm')
            # send button
            if n>=len(prompt)-2:
                sp=ease((t-2.6)/0.4); r=42*sp
                d.ellipse([W/2+330-r,935-r,W/2+330+r,935+r],fill=PUR+(255,))
                text(d,(W/2+330,930),'↑',font(FB,52*sp))
        # typing ticks visualized as dots
        for i in range(min(12,int(max(0,t-1.2)*8))):
            d.ellipse([W/2-220+i*40,1120,W/2-220+i*40+14,1134],fill=(124,92,255,200))
    elif t<6.2:  # router orbit
        lt=t-3.2
        text(d,(W/2,430),'every engine.',font(FB,104))
        text(d,(W/2,540),'vima picks the right one',font(FR,44),fill=MUT)
        cx,cy=W/2,1080
        # orbit rings pulse on beat
        for k,r in enumerate([300,390]):
            rr_ = r+14*pulse
            d.ellipse([cx-rr_,cy-rr_*0.62,cx+rr_,cy+rr_*0.62],outline=(124,92,255,120-k*40),width=4)
        names=['Seedance','Astra','Opus','Gemini','Kling']
        conv=ease((lt-1.8)/0.9)
        for i,n in enumerate(names):
            ang=lt*0.9+i*2*math.pi/5
            x=cx+math.cos(ang)*345*(1-conv); y=cy+math.sin(ang)*215*(1-conv)
            a=int(255*(1-conv*0.85))
            w=d.textlength(n,font=font(FB,42))+56
            rr(d,[x-w/2,y-42,x+w/2,y+42],42,fill=CARD+(a,),outline=(124,92,255,a),width=3)
            text(d,(x,y),n,font(FB,42),fill=TXT+(a,))
        # center prompt card grows as names converge
        cw=lerp(300,640,ease(lt/0.8)); ch=lerp(170,360,ease(lt/0.8))
        paste_card(im,imgs['tokyo'],cx,cy,cw,ch)
        d=ImageDraw.Draw(im,'RGBA')
        if conv>0.5: text(d,(cx,cy+250),'routing…',font(FM,40),fill=MUT)
    elif t<9.4:  # canvas nodes real UI
        lt=t-6.2
        text(d,(W/2,400),'direct it visually.',font(FB,92))
        nodes=[('Prompt','car reel, wet tunnel',300,760),('Reference','rear 3/4 locked',780,760),
               ('Camera','handheld, no orbit',300,1080),('Director','judge + reroll',780,1080)]
        # wires
        for i in range(len(nodes)-1):
            x1,y1=nodes[i][2],nodes[i][3]; x2,y2=nodes[i+1][2],nodes[i+1][3]
            wp=clamp((lt-0.4-i*0.35)/0.5)
            d.line([x1,y1,lerp(x1,x2,wp),lerp(y1,y2,wp)],fill=(124,92,255,180),width=5)
        for i,(title,sub,x,y) in enumerate(nodes):
            p=ease((lt-i*0.35)/0.55); s=0.7+0.3*p; a=int(255*p)
            w,h=400*s,220*s
            rr(d,[x-w/2,y-h/2,x+w/2,y+h/2],34,fill=CARD+(a,),outline=(124,92,255,a),width=3)
            text(d,(x,y-42*s),title,font(FB,46*s),fill=TXT+(a,))
            text(d,(x,y+38*s),sub,font(FR,34*s),fill=MUT+(a,))
        # live preview card
        p=ease((lt-1.6)/0.7)
        if p>0:
            paste_card(im,imgs['seattle'],W/2,1520,560*p,300*p)
            d=ImageDraw.Draw(im,'RGBA'); text(d,(W/2,1335),'live preview',font(FM,36),fill=MUT)
    elif t<12.6:  # judge gate
        lt=t-9.4
        text(d,(W/2,420),'judged before it ships.',font(FB,84))
        paste_card(im,imgs['tokyo'],W/2,900,620,760)
        d=ImageDraw.Draw(im,'RGBA')
        score=int(lerp(25,90,ease(lt/1.8)))
        # score ring
        d.ellipse([W/2-130,1330,W/2+130,1590],outline=(255,255,255,50),width=16)
        d.arc([W/2-130,1330,W/2+130,1590],start=-90,end=-90+360*score/100,fill=PUR+(255,),width=16)
        text(d,(W/2,1445),str(score),font(FB,110))
        text(d,(W/2,1535),'angle gate',font(FR,34),fill=MUT)
        for i,(lab,val) in enumerate([('angle',90),('wheels',86),('realism',92)]):
            y=1660+i*62; x0=240
            text(d,(x0,y),lab,font(FM,34),anchor='lm')
            rr(d,[420,y-14,860,y+14],14,fill=(255,255,255,30))
            rr(d,[420,y-14,420+440*val/100*ease((lt-0.5-i*0.3)/0.8),y+14],14,fill=PUR+(255,))
        if lt>2.2: text(d,(W/2,560),'weak take? rerolled.',font(FB,52),fill=(180,160,255,255))
    elif t<15.6:  # legs timeline + content pack
        lt=t-12.6
        text(d,(W/2,420),'two legs. one match cut.',font(FB,80))
        for i,(lab,imn) in enumerate([('transition','seattle'),('drive','tokyo')]):
            p=ease((lt-i*0.5)/0.7); x=300+i*480
            paste_card(im,imgs[imn],x,880,420*p,640*p)
            d=ImageDraw.Draw(im,'RGBA'); text(d,(x,1260),lab,font(FB,44))
        # timeline bar with playhead, beat ticks
        rr(d,[140,1380,940,1440],30,fill=(255,255,255,25))
        rr(d,[140,1380,140+800*clamp(lt/2.6),1440],30,fill=PUR+(255,))
        for i in range(9):
            x=180+i*90; d.line([x,1470,x,1510],fill=(124,92,255,160),width=5)
        text(d,(W/2,1620),'clips + caption + hashtags, packed',font(FR,42),fill=MUT)
    else:  # logo one introduction
        lt=t-15.6
        # streak wipe in
        for i in range(5):
            y=760+i*46; x=lerp(-500,W+200,ease(lt/0.7)-i*0.04)
            sa=int((200-i*30)*max(0,1-max(0,lt-0.9)/0.5))
            if sa>8: d.line([x-420,y,x,y],fill=(124,92,255,sa),width=7)
        logo(d,W/2,880,1.55,ease((lt-0.45)/0.9))
        text(d,(W/2,1130),'One prompt. Every engine.',font(FB,58),fill=TXT+(int(255*ease((lt-1.2)/0.6)),))
        text(d,(W/2,1240),'vima1.vercel.app',font(FM,46),fill=(180,160,255,int(255*ease((lt-1.6)/0.6))))
        # final pulse ring on chime
        rp=ease((lt-1.1)/1.2)
        if 0<rp<0.92:
            r=180+300*rp
            d.ellipse([W/2-r,880-r*0.55,W/2+r,880+r*0.55],outline=(124,92,255,int(160*(1-rp))),width=5)
    return im.convert('RGB')

# audio: 120bpm kick, ticks, whooshes, chime. Every sound has a visual above.
sr=44100; n=int(sr*DUR); buf=[0.0]*n
import random; random.seed(7)
def add(start,dur,fn,amp=0.5):
    s=int(start*sr)
    for i in range(int(dur*sr)):
        if 0<=s+i<n: buf[s+i]+=amp*fn(i/sr)
for beat in range(38):
    add(beat*0.5,0.22,lambda x: math.sin(2*math.pi*(120-60*x)*x)*math.exp(-x*14),0.55)
    add(beat*0.5+0.25,0.05,lambda x: (random.random()*2-1)*math.exp(-x*60),0.10)
for i in range(28):  # typing ticks 1.2-2.7
    add(1.2+i*0.055,0.03,lambda x: math.sin(2*math.pi*1800*x)*math.exp(-x*90),0.12)
for st in [3.2,6.2,9.4,12.6,15.6]:  # whoosh transitions
    add(st-0.25,0.5,lambda x: (random.random()*2-1)*math.sin(math.pi*x/0.5)*0.5,0.22)
for f in [523.25,659.25,783.99,1046.5]:  # logo chime
    add(16.7,1.6,lambda x,f=f: math.sin(2*math.pi*f*x)*math.exp(-x*2.2),0.16)
mx=max(abs(v) for v in buf) or 1
with wave.open('/tmp/vima-launch.wav','wb') as wv:
    wv.setnchannels(1); wv.setsampwidth(2); wv.setframerate(sr)
    wv.writeframes(b''.join(struct.pack('<h',int(max(-1,min(1,v/mx*0.89))*32767)) for v in buf))

proc=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i','/tmp/vima-launch.wav','-c:v','libx264','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-shortest','/home/hatch/workspace/your_files/vima-launch-sample.mp4'],stdin=subprocess.PIPE)
for i in range(int(FPS*DUR)):
    proc.stdin.write(frame(i/FPS).tobytes())
proc.stdin.close(); proc.wait()
print('done',proc.returncode)
