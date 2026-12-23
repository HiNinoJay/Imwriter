"""Generate the graphite drawings used on the launch screen."""
from pathlib import Path
import random
import math

root = Path(__file__).resolve().parent.parent
rng = random.Random(28)
def line(x1,y1,x2,y2,opacity=.35,width=.8):
    return f'<path d="M{x1:.1f} {y1:.1f}L{x2:.1f} {y2:.1f}" fill="none" stroke="#49443d" stroke-width="{width:.2f}" opacity="{opacity:.2f}"/>'
def sheet(x,y,w,h,angle):
    parts=[f'<g transform="translate({x} {y}) rotate({angle})">']
    # Offset, hatched cast shadow and stacked paper edges.
    parts.append(f'<path d="M0 0h{w-10}l10 10v{h-10}h-{w}z" transform="translate(-5 -5)" fill="#554b3d" opacity=".19" filter="url(#soft-shadow)"/>')
    parts.append(f'<path d="M-2 5L{w-2} 5 {w+3} {h-7} 0 {h+5}z" fill="#e4dac7" stroke="#918675" stroke-width="1"/>')
    parts.append(f'<path d="M0 0Q{w*.45:.1f} -2 {w-17} 1L{w} 18 {w-2} {h}Q{w*.5:.1f} {h+3} 1 {h-1}z" fill="url(#paper)" stroke="#9c907e" stroke-width="1.2"/>')
    parts.append(f'<path d="M{w-17} 1l-1 17 18 0" fill="#e1d7c3" stroke="#a99d89" stroke-width=".8"/>')
    # Uneven graphite at the paper edges and along the folded corner.
    for _ in range(100):
        xx=rng.uniform(2,w-3); yy=rng.choice([rng.uniform(2,7),rng.uniform(h-7,h-2)])
        parts.append(line(xx,yy,min(w-2,xx+rng.uniform(2,10)),yy+rng.uniform(-1,1),rng.uniform(.12,.34),.55))
    for _ in range(85):
        xx=rng.choice([rng.uniform(2,7),rng.uniform(w-8,w-3)]); yy=rng.uniform(18,h-3)
        parts.append(line(xx,yy,xx+rng.uniform(-2,2),min(h-2,yy+rng.uniform(2,8)),.22,.55))
    parts.append(f'<g opacity=".45" stroke="#b5a58d" stroke-width=".7">')
    for yy in range(25,h-8,18):
        parts.append(f'<path d="M10 {yy}Q{w/2:.0f} {yy+1} {w-10} {yy-1}" fill="none"/>')
    parts.append('</g>')
    # Loosely pencilled manuscript strokes.
    for yy in range(34,h-12,18):
        xx=16+rng.randrange(0,8)
        while xx < w-25:
            length=rng.randrange(6,20)
            if xx+length>w-15: break
            d=f'M{xx} {yy}q{length*.22:.1f} {-rng.randrange(1,5)} {length*.4:.1f} 0t{length*.6:.1f} -1'
            parts.append(f'<path d="{d}" fill="none" stroke="#746a5b" stroke-width="{rng.uniform(.7,1.25):.1f}" opacity="{rng.uniform(.3,.56):.2f}"/>')
            xx+=length+rng.randrange(3,8)
            if rng.random()<.14: xx+=12
    parts.append('</g>')
    return ''.join(parts)
def pencil(x,y,angle,scale=1):
    marks=''.join(line(t, rng.uniform(2,15), t+rng.uniform(3,12), rng.uniform(3,15),.27,.55) for t in range(7,157,2))
    radians=math.radians(angle)
    dx=(-10*math.cos(radians)-8*math.sin(radians))/scale
    dy=(10*math.sin(radians)-8*math.cos(radians))/scale
    return f'''<g transform="translate({x} {y}) rotate({angle}) scale({scale})">
      <path d="M0 0h169l29 9-29 9H0z" fill="#554b3d" opacity=".18" filter="url(#soft-shadow)" transform="translate({dx:.1f} {dy:.1f})"/>
      <path d="M0 0h169l29 9-29 9H0z" fill="#d6c5a6" stroke="#615748" stroke-width="1.6"/>
      <path d="M0 0h169l-4 6H0z" fill="#e4d7bc"/><path d="M0 6h165l4 6H0z" fill="#a39478"/>
      <path d="M0 12h169v6H0z" fill="#b9a88b"/><path d="M169 0l29 9-29 9-4-6 0-6z" fill="#c9b394" stroke="#796a57" stroke-width=".9"/>
      <path d="M189 6l9 3-9 3-3-3z" fill="#383735"/>
      <path d="M8 3h154M8 9h149M8 15h154" fill="none" stroke="#6d604d" stroke-width=".6" opacity=".55"/>
      <path d="M0 0h6v18H0z" fill="#8b806e" stroke="#615748"/>
      {marks}
      <path d="M-1 1q70-2 167-1m-164 18q72 2 165 0" fill="none" stroke="#6f6555" stroke-width=".7" opacity=".55"/>
    </g>'''

def eraser(x,y,angle):
    return f'''<g transform="translate({x} {y}) rotate({angle})">
      <path d="M3 13l-8 16q-1 5 7 7l57 3 18-17-8-9z" fill="#51493f" opacity=".3" filter="url(#soft-shadow)"/>
      <path d="M3 12l55 3 16-12 1 13q0 4-4 8L60 35q-2 3-7 2L8 33q-5 0-5-5z" fill="url(#eraser-side)" stroke="#b58d4c" stroke-width=".75"/>
      <path d="M58 17L74 4l1 12q0 4-4 8L59 35z" fill="url(#eraser-end)" stroke="#b58d4c" stroke-width=".65"/>
      <path d="M4 12L17 1q3-2 7-1l47 2q5 0 3 4L61 18q-3 3-7 2L7 16q-5-1-3-4z" fill="url(#eraser-top)" stroke="#c69e5d" stroke-width=".8"/>
      <path d="M7 12L19 2q2-1 5-1l45 2M7 17l48 4" fill="none" stroke="#fff0c3" stroke-width="1" opacity=".85"/>
      <g transform="matrix(1 .06 -.8 .78 21 2)" fill="#984b38" font-family="Arial, 'PingFang SC', sans-serif" font-weight="700">
        <text x="0" y="11" font-size="8">4B橡皮</text>
      </g>
      <path d="M8 26q18 3 42 4m12-5 9-9" fill="none" stroke="#bb914d" stroke-width=".65" opacity=".55"/>
    </g>'''
def pen(x,y,angle,scale=1):
    marks=''.join(line(t, rng.uniform(9,17), t+rng.uniform(4,11), rng.uniform(9,17),rng.uniform(.2,.45),.6) for t in range(9,145,2))
    radians=math.radians(angle)
    dx=(-10*math.cos(radians)-8*math.sin(radians))/scale
    dy=(10*math.sin(radians)-8*math.cos(radians))/scale
    return f'''<g transform="translate({x} {y}) rotate({angle}) scale({scale})">
      <path d="M3 4q-5 8 0 17l149 2 30-8 20 3-20-5-30-10z" fill="#554b3d" opacity=".22" filter="url(#soft-shadow)" transform="translate({dx:.1f} {dy:.1f})"/>
      <!-- Rounded lacquer cap and tapered barrel. -->
      <path d="M88 5Q120 4 150 8l6 4v7l-6 3q-31 2-62 0z" fill="url(#pen-lacquer)" stroke="#292b29" stroke-width="1.1"/>
      <path d="M5 3Q-1 5-1 13q0 8 6 10l79 1q6-1 8-4V7q-3-4-8-4z" fill="url(#pen-lacquer)" stroke="#282a28" stroke-width="1.25"/>
      <path d="M5 4q-4 8 0 18m76-18q4 9 0 19" fill="none" stroke="#141715" stroke-width="1.3" opacity=".85"/>
      <path d="M9 7q32-2 66 0m20 1q26-1 51 2" fill="none" stroke="#d1d0c2" stroke-width="1.15" opacity=".62"/>
      <path d="M9 19l67 1m20 0 48-1" fill="none" stroke="#101411" stroke-width="1.1" opacity=".7"/>
      <path d="M83 4l5 0q5 9 0 19h-5q4-10 0-19z M149 8l4 1q4 7 0 13h-4q4-7 0-14z" fill="url(#pen-plating)" stroke="#49483e" stroke-width=".65"/>
      <path d="M11 5q-3 4-1 9l5 3 45-1 7-4-2-2-7 3-40 1-4-3z" fill="url(#pen-plating)" stroke="#45483e" stroke-width=".8"/>
      <path d="M15 8q-1 4 4 6l39 0 5-2" fill="none" stroke="#e4decc" stroke-width=".85" opacity=".85"/>
      <g opacity=".13">{marks}</g>
      <!-- Grip, ferrule and split nib. -->
      <path d="M154 9q10 0 17 4l1 7q-8 3-18 2z" fill="url(#pen-lacquer)" stroke="#282b27" stroke-width="1"/>
      <path d="M169 12l4 1v8l-4 1z" fill="url(#pen-plating)" stroke="#514d40" stroke-width=".65"/>
      <path d="M173 13q7-2 13 1l16 4-15 5q-8 2-14-2z" fill="url(#nib-gold)" stroke="#514b3e" stroke-width=".85"/>
      <path d="M174 17q7-2 13 0l15 1-16 3q-7 2-12-1z" fill="url(#pen-plating)" opacity=".72"/>
      <path d="M183 15q5 1 19 3m-19 3q5-2 19-3" fill="none" stroke="#e0d5b7" stroke-width=".65"/>
      <path d="M185 18l17 0" stroke="#3b3b32" stroke-width=".8"/>
      <ellipse cx="184" cy="18" rx="1.9" ry="1.4" fill="#33372f" stroke="#c5b898" stroke-width=".55"/>
      <path d="M176 15q3-1 5 0m-5 6q3 1 5 0" fill="none" stroke="#62563d" stroke-width=".55"/>
      <path d="M189 18l12 0" stroke="#262b27" stroke-width=".55"/>
    </g>'''

def ink_drop(x,y,angle,scale):
    a=math.radians(angle)
    tip_x=x+scale*(202*math.cos(a)-18*math.sin(a))
    tip_y=y+scale*(202*math.sin(a)+18*math.cos(a))
    return f'''<g transform="translate({tip_x:.1f} {tip_y:.1f})">
      <path d="M-1 1l4 1-2 2-3-1z" fill="#242628" opacity=".88"/>
      <path d="M-9 15q2-4 8-4 4-2 9 1 8 0 10 4-1 4-8 5-5 3-13 0-8 0-9-3z" fill="#484947" opacity=".22"/>
      <path d="M-8 15q4-4 10-3 5-1 9 2 6 0 6 3-4 3-10 3-6 2-12-1-5-1-3-4z" fill="url(#ink-pool)" stroke="#303230" stroke-width=".6"/>
      <path d="M-5 15q5-2 10-1" fill="none" stroke="#a8aaa5" stroke-width=".8" opacity=".7"/>
      <ellipse cx="22" cy="20" rx="2.5" ry="1.4" fill="#363936" opacity=".85"/>
      <ellipse cx="-14" cy="19" rx="1.5" ry=".9" fill="#363936" opacity=".65"/>
    </g>'''

def ink_bottle(x,y):
    return f'''<g transform="translate({x} {y}) rotate(-8)">
      <!-- Thick, square glass with a visible right-hand facet. -->
      <path d="M7 57L-7 73q-3 6 8 10l46 9 25-15-9-18z" fill="#302d27" opacity=".32" filter="url(#soft-shadow)"/>
      <path d="M5 34Q5 29 12 27l27-9 29 8q5 2 5 8l-1 37q0 7-6 10L34 91 9 81Q4 79 4 72z" fill="url(#glass-edge)" stroke="#343d39" stroke-width="1.4"/>
      <path d="M8 35l25 8 1 43L10 77Q7 75 7 69z" fill="url(#glass-front)"/>
      <path d="M34 43l35-12-1 39q0 5-5 7L35 87z" fill="url(#glass-side)"/>
      <path d="M9 32l30-10 30 8-35 13z" fill="url(#glass-top)" stroke="#414b43" stroke-width=".9"/>
      <path d="M9 40l23 7 1 33-22-8Q8 69 9 40z M37 47l29-11-1 33-29 11z" fill="#111410" opacity=".72"/>
      <path d="M11 44l20 6m8 0 25-9" fill="none" stroke="#6e7765" stroke-width=".7" opacity=".5"/>
      <path d="M8 35l25 9 36-13M34 45l1 34M8 70q1 5 5 7l20 8m3 0 29-10q4-2 4-8" fill="none" stroke="#a8b7a6" stroke-width="1.2" opacity=".8"/>
      <path d="M8 37l1 22m1 8 1 6m23-26 1 23m33-35-1 21m-29 26 22-7" fill="none" stroke="#d4dcd0" stroke-width="1.1" opacity=".78"/>
      <path d="M12 34l14 4m18 1 20-7M12 76l18 7m7 1q11-9 25-10" fill="none" stroke="#c4cbb8" stroke-width="1.7" opacity=".65"/>
      <path d="M12 78l20 8 3 3 32-11" fill="none" stroke="#56645a" stroke-width="1.6"/>
      <path d="M16 74l13 5m12 2q10-7 21-9" fill="none" stroke="#ecede0" stroke-width=".9" opacity=".75"/>
      <!-- Open threaded neck, dark inside. -->
      <path d="M23 13v12q13 9 30 0V12z" fill="url(#glass-neck)" stroke="#202923" stroke-width="1.3"/>
      <path d="M22 16q15 7 32-1m-32 5q15 7 32-1m-31 5q14 7 29-1" fill="none" stroke="#141b17" stroke-width="2.4"/>
      <path d="M23 15q14 6 29-1m-28 5q13 5 26-1m-25 5q12 5 24-1" fill="none" stroke="#7b8978" stroke-width=".9" opacity=".9"/>
      <ellipse cx="38" cy="11" rx="16.5" ry="6.6" fill="url(#glass-top)" stroke="#19221b" stroke-width="1.4"/>
      <ellipse cx="38" cy="11" rx="12.7" ry="4.5" fill="#111913" stroke="#647967" stroke-width="1.1"/>
      <path d="M27 11q10-6 22-1m-23 3q11 6 24-1" fill="none" stroke="#a5b4a1" stroke-width="1" opacity=".85"/>
      <path d="M24 12q1-4 8-6m13 0q5 1 7 4" fill="none" stroke="#d1dbca" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M26 19l3 1m13 5 6-2M7 38l1 7m61 19-1 7" fill="none" stroke="#e5e7d9" stroke-width="1.2" opacity=".7"/>
      <g transform="translate(81 60) rotate(22)">
        <path d="M0 3v13q12 6 25 0V3z" fill="url(#glass-neck)" stroke="#262d27" stroke-width="1.1"/>
        <ellipse cx="12.5" cy="3" rx="12.5" ry="4.7" fill="#424942" stroke="#252c25" stroke-width="1"/>
        <path d="M4 8v8m4-7v9m5-8v9m5-10v8m4-10v8" stroke="#788077" stroke-width=".8"/>
      </g>
    </g>'''

head='''<defs>
 <filter id="soft-shadow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
 <linearGradient id="paper" x2=".7" y2="1"><stop stop-color="#faf5e9"/><stop offset="1" stop-color="#e9dfcd"/></linearGradient>
 <linearGradient id="eraser-top" x2=".75" y2="1"><stop stop-color="#ffe3a2"/><stop offset=".48" stop-color="#f5d28b"/><stop offset="1" stop-color="#e9bf72"/></linearGradient>
 <linearGradient id="eraser-side" x2="0" y2="1"><stop stop-color="#e6b86c"/><stop offset=".5" stop-color="#d5a452"/><stop offset="1" stop-color="#bf8b3d"/></linearGradient>
 <linearGradient id="eraser-end" x2="1" y2=".7"><stop stop-color="#d9a959"/><stop offset="1" stop-color="#bc8840"/></linearGradient>
 <linearGradient id="pen-lacquer" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#272b29"/><stop offset=".12" stop-color="#525751"/><stop offset=".25" stop-color="#9a9c8f"/><stop offset=".34" stop-color="#484d47"/><stop offset=".58" stop-color="#202421"/><stop offset=".8" stop-color="#151916"/><stop offset=".94" stop-color="#434840"/><stop offset="1" stop-color="#232722"/></linearGradient>
 <linearGradient id="pen-plating" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#6b6758"/><stop offset=".18" stop-color="#e8dfc9"/><stop offset=".32" stop-color="#a99e84"/><stop offset=".55" stop-color="#615d50"/><stop offset=".78" stop-color="#c7baa0"/><stop offset="1" stop-color="#746a54"/></linearGradient>
 <linearGradient id="nib-gold" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#796746"/><stop offset=".25" stop-color="#d7c29a"/><stop offset=".5" stop-color="#eee0b7"/><stop offset=".58" stop-color="#a18a60"/><stop offset="1" stop-color="#665438"/></linearGradient>
 <linearGradient id="pen" x2="0" y2="1"><stop stop-color="#74706a"/><stop offset=".25" stop-color="#484640"/><stop offset=".65" stop-color="#35332f"/><stop offset="1" stop-color="#55514b"/></linearGradient>
 <linearGradient id="glass-edge" x2=".9" y2="1"><stop stop-color="#626c5c"/><stop offset=".12" stop-color="#b3b9a4"/><stop offset=".27" stop-color="#343d32"/><stop offset=".65" stop-color="#171d18"/><stop offset=".85" stop-color="#819080"/><stop offset="1" stop-color="#303a30"/></linearGradient>
 <linearGradient id="glass-front" x2="1" y2=".2"><stop stop-color="#20271f"/><stop offset=".12" stop-color="#101510"/><stop offset=".72" stop-color="#151a15"/><stop offset="1" stop-color="#343b30"/></linearGradient>
 <linearGradient id="glass-side" x2=".9" y2="1"><stop stop-color="#374036"/><stop offset=".18" stop-color="#111712"/><stop offset=".56" stop-color="#0d120e"/><stop offset=".8" stop-color="#252d23"/><stop offset="1" stop-color="#515b49"/></linearGradient>
 <linearGradient id="glass-top" x2=".85" y2="1"><stop stop-color="#8c9885"/><stop offset=".18" stop-color="#2a352a"/><stop offset=".4" stop-color="#53634f"/><stop offset=".63" stop-color="#182019"/><stop offset=".85" stop-color="#75826b"/><stop offset="1" stop-color="#242e24"/></linearGradient>
 <linearGradient id="glass-neck" x2="1" y2=".15"><stop stop-color="#202a20"/><stop offset=".12" stop-color="#697661"/><stop offset=".26" stop-color="#29352a"/><stop offset=".64" stop-color="#111a13"/><stop offset=".84" stop-color="#4e5e4c"/><stop offset="1" stop-color="#20291f"/></linearGradient>
 <linearGradient id="ink-glass" x2="1" y2=".8"><stop stop-color="#a7b7b8"/><stop offset=".23" stop-color="#eef1e9"/><stop offset=".55" stop-color="#b6c3bd"/><stop offset="1" stop-color="#687c7e"/></linearGradient>
 <linearGradient id="ink-black" x2=".8" y2="1"><stop stop-color="#555a56"/><stop offset=".35" stop-color="#303532"/><stop offset="1" stop-color="#181c1a"/></linearGradient>
 <radialGradient id="ink-pool" cx=".4" cy=".35" r=".75"><stop stop-color="#555954"/><stop offset=".5" stop-color="#303530"/><stop offset="1" stop-color="#1d211e"/></radialGradient>
</defs>'''
items=[
 sheet(14,137,280,355,-12), sheet(39,151,272,345,-8),
 sheet(1101,66,265,325,13), sheet(1080,88,258,322,8),
 sheet(-82,691,290,330,-21), sheet(1195,691,280,325,17),
 pen(92,548,-29,1.05), pencil(28,700,0,1.0),
 pencil(1110,456,30,1.15), pen(1210,577,133,.92),
 eraser(1183,225,18),
 ink_bottle(272,527), ink_drop(92,548,-29,1.05),

]
desk='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 900">'+head+''.join(items)+'</svg>'
(root/'assets/launch-desk-sketch.svg').write_text(desk)

# Graphite strokes clipped to the typewriter shell, with denser shading at its edges.
parts=['''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -70 620 540">
<defs><clipPath id="case"><path d="M132 181q11-15 35-16h282q30 0 44 22l53 186q9 32-16 47l-30 12H130l-31-11q-23-12-15-42z"/></clipPath></defs>
<g clip-path="url(#case)">''']
for _ in range(6500):
    x=rng.uniform(70,550); y=rng.uniform(168,437)
    length=rng.uniform(3,21)
    angle=rng.choice([-.65,-.55,-.45,.65]) + rng.uniform(-.18,.18)
    parts.append(line(x,y,x+math.cos(angle)*length,y+math.sin(angle)*length,rng.uniform(.17,.58),rng.uniform(.35,.9)))
parts.append('</g>')
parts.append('</svg>')
(root/'assets/launch-typewriter-graphite.svg').write_text(''.join(parts))
