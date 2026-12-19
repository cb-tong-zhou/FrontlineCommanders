// WebGL2 map renderer: high-resolution coastlines, relief shading, animated ocean,
// smooth rounded nation borders with inner glow, burning scorched earth and drifting clouds.
import { MAP_W, MAP_H, HI_SCALE, HI_LAND, LAT_TOP, DEG } from './map-data.js';
import * as WXM from './weather.js';
const WEATHER = WXM.WEATHER || [];
// Koppen-style climate looks: [tint r,g,b, tint strength, seasonal snow, winter-dry browning, summer-dry browning, permanent ice]
const DEFAULT_CLIM = ['ocean', 'af', 'am', 'aw', 'bwh', 'bwk', 'bs', 'cs', 'cfa', 'cfb', 'dfb', 'dfc', 'et', 'ef', 'h'];
const CLIM_LOOK = {
  af: [.09, .30, .10, .55, 0, 0, 0, 0],      // tropical rainforest: deep lush green
  am: [.14, .34, .11, .5, 0, .15, 0, 0],     // tropical monsoon
  aw: [.52, .53, .24, .45, 0, .45, 0, 0],    // savanna: yellow-green, browns in the dry season
  bwh: [.84, .67, .42, .55, 0, 0, 0, 0],     // hot desert: sand and ochre
  bwk: [.60, .54, .45, .5, .3, 0, 0, 0],     // cold desert: grey-brown, light winter snow
  bs: [.56, .53, .32, .45, .25, .3, .15, 0], // steppe: olive grass
  cs: [.50, .50, .27, .4, .04, 0, .5, 0],    // Mediterranean: dry gold-green, browner in summer
  cfa: [.20, .40, .15, .4, .08, .1, 0, 0],   // humid subtropical
  cfb: [.26, .48, .20, .4, .15, .05, 0, 0],  // oceanic: fresh green
  dfb: [.18, .34, .15, .4, .68, .3, 0, 0],   // humid continental: darker green, snowy winters
  dfc: [.11, .24, .13, .45, .95, .15, 0, 0], // subarctic / boreal: dark conifer green, long snow
  et: [.46, .45, .39, .5, 1, 0, 0, 0],       // tundra: brown-grey moss, snow most of the year
  ef: [.92, .94, .98, .7, 1, 0, 0, 1],       // ice cap
  h: [.48, .45, .41, .4, .6, .1, 0, 0],      // highland: rock and alpine meadow
};
export const HEIGHT_SCALE = 5.5; // tallest peaks, in tiles

const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a,0.,1.); }`;

const FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uLand, uTerr, uOcean, uOwn, uPal, uWx, uClim;
uniform vec2 uClimN; uniform float uClimOn, uSumN;
uniform vec2 uRes, uCam, uOff, uWxN; uniform float uDpr, uZoom, uTime, uTilt, uF, uLift, uWinter, uWxOn, uQ; uniform int uHover, uSteps;
out vec4 frag;
const vec2 SZ = vec2(${MAP_W}., ${MAP_H}.);
const float LAT0 = ${LAT_TOP.toFixed(3)}, DEGT = ${DEG.toFixed(4)};

float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
// x-periodic noise for world-space detail: the world wraps every SZ.x tiles, so the lattice wraps every P cells.
// K(s) rounds a scale so that SZ.x*K(s) is a whole number of lattice cells (no seam at the date line).
#define PK(s) floor((s)*SZ.x+.5)
#define K(s) (PK(s)/SZ.x)
float vnP(vec2 p, float P){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f); float x0=mod(i.x,P), x1=mod(i.x+1.,P);
  return mix(mix(h21(vec2(x0,i.y)),h21(vec2(x1,i.y)),u.x), mix(h21(vec2(x0,i.y+1.)),h21(vec2(x1,i.y+1.)),u.x), u.y); }
float fbmP(vec2 p, int o, float P){ float s=0., a=.5, n=0.; for(int i=0;i<6;i++){ if(i>=o) break; s+=a*vnP(p,P); n+=a; p=p*2.+vec2(17.1,9.7); P*=2.; a*=.5; } return s/n; }
// world wraps horizontally: wrap integer tile x
int wrapX(int x){ return x - int(floor(float(x)/SZ.x))*int(SZ.x); }
float fbm(vec2 p, int o){ float s=0., a=.5, n=0.; for(int i=0;i<6;i++){ if(i>=o) break; s+=a*vn(p); n+=a; p=p*2.03+vec2(17.1,9.7); a*=.5; } return s/n; }

vec4 own(ivec2 c){ c.x = wrapX(c.x); c.y = clamp(c.y, 0, int(SZ.y)-1); return texelFetch(uOwn, c, 0); }
int oid(vec4 t){ return int(t.r*255.+.5); }
vec4 pal(int o){ return texelFetch(uPal, ivec2(o,0), 0); }
float elev(vec2 p){ return texture(uTerr, p/SZ).a; }
// weather grid: 3 stacked bands of RGBA intensities, linearly blended between cells
// band 0 = rain, storm, snow, blizzard   band 1 = sand, heat, fog, ash   band 2 = monsoon, radglow, -, -
vec4 cls(vec2 uv, float band){ vec2 c = vec2(uv.x*uClimN.x, clamp(uv.y*uClimN.y, .5, uClimN.y-.5)); return texture(uClim, vec2(c.x/uClimN.x, (c.y + band*uClimN.y)/(2.*uClimN.y))); }
vec4 wxs(vec2 uv, float band){ vec2 c = vec2(uv.x*uWxN.x, clamp(uv.y*uWxN.y, .5, uWxN.y-.5)); return texture(uWx, vec2(c.x/uWxN.x, (c.y + band*uWxN.y)/(3.*uWxN.y))); }
// screen-space falling particles (cheap: one hash per pixel)
float flakes(vec2 sc, vec2 vel, float sz, float dens){ vec2 g = (sc + vel*uTime)/sz; vec2 id = floor(g), f = fract(g)-.5; float h = h21(id); return step(1.-dens, h) * (1.-smoothstep(.15,.45,length(f + (vec2(h21(id+3.1), h21(id+7.7))-.5)*.4))); }
// 3D relief: hills and mountains rise out of the map as the camera tilts (heights in tiles)
const float HS = ${HEIGHT_SCALE.toFixed(2)};
float hgt(vec2 p){
  float e = elev(p);
  float m = pow(max(0., e-.32)/.68, 1.6);
  float ridge = smoothstep(.55,.95,e) * (vnP(p*K(1.7), PK(1.7)) - .5) * .7;
  return uLift * (HS*m + ridge);
}

void main(){
  vec2 sc = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y)/uDpr;
  // perspective camera: cast a ray from the eye through this pixel onto the ground plane
  vec2 sp = sc - uRes*.5 - uOff;
  float st = sin(uTilt), ct = cos(uTilt), D = uF/uZoom;
  vec3 C = vec3(uCam.x, uCam.y + D*st, D*ct);
  vec3 dir = vec3(0.,-st,-ct)*uF + vec3(1.,0.,0.)*sp.x - vec3(0.,-ct,st)*sp.y;
  float trc = C.z / max(1e-3, -dir.z);
  if (uLift > .002) {
    // march the eye ray through the heightfield so mountains stand up and hide what is behind them
    float hmax = uLift*(HS+.4);
    float tA = max(0., (C.z - hmax) / max(1e-3, -dir.z)), tB = trc;
    float dt = (tB - tA) / float(uSteps), tt = tA, pt = tA; bool hit = false;
    for (int k = 0; k < 56; k++) {
      if (k >= uSteps) break;
      vec3 r = C + dir*tt;
      if (r.z <= hgt(r.xy)) { hit = true; break; }
      pt = tt; tt += dt;
    }
    if (hit) for (int k = 0; k < 6; k++) { if (k >= 3 + uSteps/14) break; float mt = (pt+tt)*.5; vec3 r = C + dir*mt; if (r.z <= hgt(r.xy)) tt = mt; else pt = mt; }
    trc = hit ? tt : tB;
  }
  vec2 p = C.xy + dir.xy*trc;
  float dist = trc*length(dir);
  float px = dist/uF;                                      // one css pixel in tiles at this depth
  float lzoom = 1./px;
  float detail = clamp(lzoom/3., 0., 1.);
  bool inside = p.y>=0. && p.y<SZ.y;   // the world wraps east-west, only the poles are edges
  vec2 uv = p/SZ;
  float t = uTime;
  // ---------- weather sample ----------
  vec4 WA = vec4(0.), WB = vec4(0.), WC = vec4(0.);
  if (uWxOn > .5 && inside) { WA = wxs(uv, 0.); WB = wxs(uv, 1.); WC = wxs(uv, 2.); }
  float wvis = .3 + .7*smoothstep(1., 5., lzoom);                // regional tints always, full effects up close
  float wclose = smoothstep(2., 7., lzoom) * (.4 + .6*smoothstep(0., .5, uTilt));
  float wet = clamp(WA.r + WA.g*.6 + WC.r, 0., 1.);
  // nuclear winter by latitude: the snowline marches from the poles toward the equator
  float alat = abs(LAT0 - p.y*DEGT);
  float snowLine = 60. - 45.*uWinter;
  float nwSnow = uWinter > .001 ? smoothstep(snowLine - 2., snowLine + 9., alat) * smoothstep(0., .25, uWinter) : 0.;
  float tropic = 1. - smoothstep(12., 28., alat);           // the tropics keep some green

  // ---------- ocean ----------
  float od = inside ? texture(uOcean, uv).r : 1.;
  vec3 deep = vec3(.025,.09,.22), mid = vec3(.05,.24,.42), shal = vec3(.16,.52,.62);
  vec3 ocean = mix(shal, mid, smoothstep(0.,.18,od)); ocean = mix(ocean, deep, smoothstep(.15,.9,od));
  float lv = inside ? texture(uLand, uv).r : 0.;
  bool seaVis = lv < .75, landVis = lv > .25;
  float w1 = .5;
  if (seaVis) {
  float od2 = clamp(lzoom/6., 0., 1.);
  w1 = fbmP(p*K(.32) + vec2(t*.05, t*.021), uQ > .5 ? 3 : 2, PK(.32));
  if (od2 > .02) { float w2 = fbmP(p*K(.9) - vec2(t*.07, -t*.04), 3, PK(.9)); ocean += vec3(.35,.55,.65) * pow(max(0., w2*w1*2.-.6), 3.) * 1.2 * od2;
    float spark = pow(vnP(p*K(2.1) + vec2(t*.5, t*.2), PK(2.1)), 24.) * od2; ocean += spark*.25*(1.-uLift); }
  ocean *= .93 + .14*w1;
  float foamBand = 1.-smoothstep(0.,.035,od);
  if (foamBand > 0.) { float foam = foamBand * smoothstep(.45,.7, vnP(p*K(2.2) + vec2(t*.3,0.), PK(2.2)) * .6 + (1.-od/.035)*.5);
    ocean = mix(ocean, vec3(.85,.93,.95), foam*.55); }
  if (uLift > .002 && lzoom > 1.5) {
    // close-up sea: rolling wave normals, sun glint and deeper water toward the horizon
    vec2 wp = p*K(1.6), wq = p*K(3.68);
    float wa = vnP(wp + vec2(t*.6, t*.25), PK(1.6)), wb = vnP(wq - vec2(t*.45, -t*.7), PK(3.68));
    float wdx = vnP(wp + vec2(t*.6 + .15, t*.25), PK(1.6)) - wa, wdy = vnP(wq - vec2(t*.45, -t*.7) + vec2(0., .15), PK(3.68)) - wb;
    vec3 wn = normalize(vec3(-wdx*1.1, -wdy*1.1, 1.));
    vec3 vdir = normalize(C - vec3(p, 0.));
    vec3 ldir = normalize(vec3(-.55,-.65,.55));
    float spec = pow(max(0., dot(reflect(-ldir, wn), vdir)), 24.) * .35 * clamp(lzoom/14., 0., 1.);
    float fres = pow(1. - max(0., vdir.z), 3.);
    vec3 sea = ocean * (.85 + .3*dot(wn, ldir));
    sea = mix(sea, deep*.8 + vec3(.04,.08,.14), clamp(fres*.6, 0., .5));
    sea += vec3(1.,.95,.8) * spec * 1.4 + vec3(.6,.75,.85) * smoothstep(.7,.95, wa*wb*1.8) * .05;
    ocean = mix(ocean, sea, uLift);
  }
  }
  // nuclear winter at sea: dull steel water, pack ice creeping out from the poles
  if (uWinter > .001) {
    float ol = dot(ocean, vec3(.299,.587,.114));
    ocean = mix(ocean, vec3(ol)*vec3(.85,.92,1.), .45*uWinter) * (1. - .18*uWinter);
    float iceLine = 72. - 32.*uWinter;
    float ifine = clamp(lzoom/3., 0., 1.);   // fine floe detail only when it can be resolved (no aliasing far out)
    float ice = smoothstep(iceLine, iceLine + 6., alat + (vnP(p*K(.06), PK(.06))-.5)*8. + (vnP(p*K(.35), PK(.35))-.5)*4.*ifine);
    float crack = ifine > .01 ? smoothstep(.04, .0, abs(vnP(p*K(1.3), PK(1.3)) - .5)) * .35 * ifine : 0.;
    ocean = mix(ocean, vec3(.8,.86,.9)*(1. - crack), ice*.85);
  }

  ocean *= 1. - (.18*wet + .25*WA.g)*wvis;
  ocean = mix(ocean, vec3(.55,.6,.65)*(.8+.3*w1), clamp(WA.a*.35 + WA.b*.12, 0., .5)*wvis);

  // ---------- land ----------
  float aa = max(fwidth(lv)*.8, .02);
  float la = smoothstep(.5-aa, .5+aa, lv);
  vec4 tr = texture(uTerr, uv);
  vec3 land = tr.rgb;
  float e = tr.a;
  float dn = .5, d2 = .5; vec3 n = vec3(0.,0.,1.);
  if (landVis) {
  int oc = uQ > .5 ? 4 : 3;
  dn = fbmP(p*K(1.9), oc, PK(1.9));
  d2 = detail > .05 ? fbmP(p*K(7.3), 2, PK(7.3)) : .5;
  // relief normal from smooth elevation plus micro detail
  float ex = elev(p+vec2(.5,0.)) - elev(p-vec2(.5,0.));
  float ey = elev(p+vec2(0.,.5)) - elev(p-vec2(0.,.5));
  float mx = 0., my = 0.;
  if (detail > .05 && uQ > .25) { mx = (fbmP(p*K(1.9)+vec2(.05,0.),oc,PK(1.9))-dn) * 6.*detail; my = (fbmP(p*K(1.9)+vec2(0.,.05),oc,PK(1.9))-dn) * 6.*detail; }
  n = normalize(vec3(-(ex*5.+mx*e*1.5), -(ey*5.+my*e*1.5), 1.));
  }
  if (landVis && uLift > .002) {
    float hx = hgt(p+vec2(.3,0.)) - hgt(p-vec2(.3,0.)), hy = hgt(p+vec2(0.,.3)) - hgt(p-vec2(0.,.3));
    n = normalize(n + vec3(-hx/.6, -hy/.6, 0.)*1.2);
  }
  float lambert = dot(n, normalize(vec3(-.55,-.65,.55)));
  land *= .78 + .38*lambert;
  // steep rock faces and dark valleys when the relief is up
  float steep = 1. - n.z;
  land = mix(land, vec3(.42,.38,.34)*(.7+.5*lambert), clamp(steep*2.2, 0., .6) * uLift * smoothstep(.45,.65,e));
  land *= .9 + .2*mix(.5, dn, detail) + (d2-.5)*.12*detail;
  // ---------- climate zones (Koppen-style): base tint, seasonal greening/browning, seasonal snow, ice caps ----------
  float csnow = 0.;
  if (uClimOn > .5 && landVis && inside) {
    vec4 CA = cls(uv, 0.), CB = cls(uv, 1.);
    float lat = LAT0 - p.y*DEGT;
    float s = uSumN * (lat < 0. ? -1. : 1.) * smoothstep(8., 25., abs(lat));   // local summer -1..1, flat in the deep tropics
    vec3 lit = (.78 + .38*lambert) * (.9 + .2*mix(.5, dn, detail)) * vec3(1.);
    land = mix(land, CA.rgb*lit, CA.a*.6);
    // dry season browning: CB.g = winter-dry / dormant (savanna, steppe, continental), CB.b = summer-dry (Mediterranean)
    float brown = CB.g*max(0., -s) + CB.b*max(0., s);
    land = mix(land, land*vec3(1.08,.93,.74), clamp(brown*.55, 0., .5));
    land = mix(land, land*vec3(.88,1.08,.84), CB.g*max(0., s)*.25);      // wet-season / summer flush of green
    // seasonal snow: higher propensity = snow arrives earlier and stays longer
    csnow = clamp((CB.r*1.6 - .6) - s*CB.r*1.1, 0., 1.);
    float scov = csnow * smoothstep(.2, .7, dn*.8 + e*.5 + csnow*.45 - .15);
    land = mix(land, vec3(.93,.95,1.)*(.82+.25*lambert), clamp(scov, 0., 1.)*.72);
    land = mix(land, vec3(.9,.94,.98)*(.85+.2*lambert)*(.94+.1*d2), CB.a*.85);  // permanent ice
  }
  float snow = smoothstep(.9,1., e + (dn-.5)*.3) * .8;
  land = mix(land, vec3(.95,.97,1.)*(.85+.25*lambert), snow);
  // beach
  land = mix(land, vec3(.86,.8,.6), (1.-smoothstep(.5,.62,lv))*.65*(1.-snow));
  // nuclear winter on the ground: dead vegetation and soot on bare soil, before snow settles on top.
  // Applied to the land only, so nation colours painted on top keep their full chroma.
  if (uWinter > .001) {
    float ll = dot(land, vec3(.299,.587,.114));
    vec3 dead = vec3(ll)*vec3(1.02,.97,.9);
    land = mix(land, dead, clamp(uWinter*(.85 - .45*tropic), 0., .85));
    land *= 1. - .12*uWinter;
    land = mix(land, vec3(.27,.25,.23)*(.8+.4*dn), uWinter*.12);
  }
  // ---------- weather on the ground ----------
  {
    float dw = wvis;
    // rain / monsoon: wet, darker, richer soil; monsoon pushes everything lush green
    land = mix(land, land*vec3(.72,.78,.8), wet*.55*dw);
    land = mix(land, land*vec3(.62,1.08,.66) + vec3(0.,.03,0.), WC.r*.55*dw);
    if (wclose > 0.) land += vec3(.35,.4,.45) * pow(vnP(p*K(6.) + vec2(t*.7, 0.), PK(6.)), 10.) * wet * wclose * .6; // puddle glints
    // snow cover: thicker on high ground and in hollows of the noise; nuclear winter dusts everything
    float sc0 = clamp(WA.b + WA.a + nwSnow*.95 + uWinter*.12*(1.-tropic), 0., 1.);
    float cover = sc0 * smoothstep(.25, .75, dn*.7 + e*.6 + sc0*.35 - .2);
    land = mix(land, vec3(.93,.95,1.)*(.82+.25*lambert), clamp(cover*.85, 0., .9)*max(dw, nwSnow));
    // sand drifts and heat-bleached ground
    land = mix(land, vec3(.82,.64,.4)*(.85+.3*d2), WB.r*.45*dw);
    land = mix(land, land*vec3(1.12,1.02,.82), WB.g*.6*dw);
    // ash fall greys the land
    land = mix(land, vec3(.3,.29,.28)*(.8+.4*dn), clamp(WB.a*.55, 0., .7)*dw);
  }
  // soot-dimmed brown-grey sunlight over everything on the ground (snow included)
  if (uWinter > .001) land *= mix(vec3(1.), vec3(.84,.82,.8), uWinter);

  // ---------- territory: smooth 2x2 majority contour ----------
  vec2 q = p - .5; ivec2 i0 = ivec2(floor(q)); vec2 f = fract(q);
  vec4 T0 = own(i0), T1 = own(i0+ivec2(1,0)), T2 = own(i0+ivec2(0,1)), T3 = own(i0+ivec2(1,1));
  int o[4] = int[4](oid(T0), oid(T1), oid(T2), oid(T3));
  float W[4] = float[4]((1.-f.x)*(1.-f.y)*T0.a, f.x*(1.-f.y)*T1.a, (1.-f.x)*f.y*T2.a, f.x*f.y*T3.a);
  float tot = W[0]+W[1]+W[2]+W[3];
  int best = 0, sec = -1; float bs = -1., ss = 0.;
  for (int k=0;k<4;k++){ float s=0.; for(int j=0;j<4;j++) if(o[j]==o[k]) s+=W[j]; if(s>bs){bs=s; best=o[k];} }
  for (int k=0;k<4;k++){ if(o[k]==best) continue; float s=0.; for(int j=0;j<4;j++) if(o[j]==o[k]) s+=W[j]; if(s>ss){ss=s; sec=o[k];} }
  float m = tot > 0. ? (bs-ss)/tot : 1.;
  float gmax = max(max(T0.g,T1.g),max(T2.g,T3.g));
  float scorch = gmax > .9 ? 1. : 0.;
  float radv = (gmax > .35 && gmax < .6) ? 1. : 0.;
  // real-world country lines, drawn as smooth contours of the region raster
  vec3 col = land;
  {
    int r[4] = int[4](int(T0.b*255.+.5), int(T1.b*255.+.5), int(T2.b*255.+.5), int(T3.b*255.+.5));
    float rb = -1., rs = 0.; int rbest = 0;
    for (int k=0;k<4;k++){ float s=0.; for(int j=0;j<4;j++) if(r[j]==r[k]) s+=W[j]; if(s>rb){rb=s; rbest=r[k];} }
    for (int k=0;k<4;k++){ if(r[k]==rbest) continue; float s=0.; for(int j=0;j<4;j++) if(r[j]==r[k]) s+=W[j]; rs=max(rs,s); }
    if (tot > 0. && rs > 0.) {
      float rm = (rb-rs)/tot; float fw = fwidth(rm)+1e-4;
      float rl = 1.-smoothstep(fw*.6, fw*1.6, rm);
      col = mix(col, col*.62, rl * clamp(lzoom/2.5-.3, 0., .8));
    }
  }
  if (tot > 0.) {
    float th = max(.1, 1.1*fwidth(m)), fa = fwidth(m)+1e-4;
    float line = (sec >= 0) ? 1.-smoothstep(th, th+fa, m) : 0.;
    // land still held by the Sovereign Directorate: an oxblood occupation zone with a faint hatch, so the
    // enemy reads as the enemy at a glance, and its front line with the rebels pulses red
    if (best == 0) {
      float lum = dot(col, vec3(.3,.59,.11));
      vec3 dk = mix(vec3(lum)*vec3(.75,.22,.24), vec3(.36,.05,.08), .5);
      col = mix(col, dk, .72) * (.82 + .3*lambert);
      float hz = clamp(lzoom/2. - .2, 0., 1.);
      float hs = smoothstep(.78, .84, fract((p.x - p.y)*.22));
      col = mix(col, col*.55, hs*.55*hz);
      if (sec > 0) col = mix(col, vec3(1.,.16,.1)*(.8 + .2*sin(t*4.)), line*.95);
    }
    if (best > 0) {
      vec4 P = pal(best);
      // inner glow: how much of the neighbourhood belongs to someone else
      float diff = 0.; float jit = vnP(p*K(.7), PK(.7))*1.5; int gs = uQ > .5 ? 12 : 6;
      for (int k=0;k<12;k++){
        if (k >= gs) break;
        float ang = float(k)*(6.2832/float(gs)) + jit; float r = (k*2<gs) ? 1.3 : 2.6;
        vec4 s = own(ivec2(floor(p + vec2(cos(ang),sin(ang))*r)));
        if (s.a > .5 && oid(s) != best) diff += 1.;
      }
      float glow = smoothstep(0., float(gs)*.5, diff);
      bool mine = P.a > .9, ally = P.a > .5 && !mine;
      float fill = .36 + .34*glow + (mine ? .06 : 0.) + (best==uHover ? .1 : 0.) + .2*uWinter;
      vec3 pc = P.rgb;
      col = mix(land*(.65+.35*lambert), pc*(.85+.3*lambert), fill);
      col += pc * glow * .12;
      if (mine) { float pulse = .5+.5*sin(t*3.); col += vec3(.04)*pulse*glow; }
      vec3 bc = mine ? mix(pc, vec3(1.,.97,.8), .55 + .25*sin(t*3.)) : pc*mix(.45, 1.05, uWinter);
      if (ally) bc = mix(pc, vec3(.6,1.,.7), .5);
      col = mix(col, bc, line);
    } else if (sec > 0) {
      vec4 P = pal(sec);
      col = mix(col, P.a > .9 ? mix(P.rgb, vec3(1.,.97,.8), .55) : P.rgb*mix(.45, 1.05, uWinter), line);
    }
    if (scorch > .5 && best > 0) {
      float fl = fbmP(p*K(2.5) + vec2(0., -t*1.5), 3, PK(2.5));
      vec3 fire = mix(vec3(.25,.05,.02), vec3(1.,.55,.08), smoothstep(.45,.8,fl));
      fire += vec3(1.,.85,.3) * pow(fl, 6.) * 2.;
      col = mix(col*.45, fire, .55 + .3*sin(t*9. + p.x*(6.2832*floor(SZ.x/6.2832+.5)/SZ.x)));
    }
  }
  if (radv > .5) {
    float rn = fbmP(p*K(1.3) + vec2(t*.2, -t*.1), 3, PK(1.3));
    vec3 ash = vec3(.18,.17,.15) * (.7 + .6*rn);
    col = mix(ash, vec3(.45,.95,.25), smoothstep(.62,.8,rn) * (.5+.5*sin(t*4.+rn*9.)) * .6);
    col += vec3(.9,.35,.05) * pow(fbmP(p*K(3.)+vec2(0.,-t*.8),2,PK(3.)), 5.) * 2.;
  }
  vec3 c = mix(ocean, col, la);
  // coastline ink
  float coast = 1.-smoothstep(0., aa*2.2+px*.6, abs(lv-.5));
  c = mix(c, c*.55, coast*.6);

  // ---------- clouds with shadows ----------
  float cf = clamp(1.45 - uZoom*.16, 0., 1.);
  if (cf > 0.) {
    vec2 cp = p*K(.03) + vec2(t*.004, t*.0015);
    int co = uQ > .5 ? 5 : 3;
    float cl = smoothstep(.58,.82, fbmP(cp, co, PK(.03)));
    float sh = smoothstep(.58,.82, fbmP(cp + vec2(.018,.03), co, PK(.03)));
    c *= 1. - sh*.22*cf;
    c = mix(c, vec3(.96,.97,1.), cl*.45*cf);
  }
  if (!inside) c = mix(c, deep*.6, .5);
  // atmospheric haze toward the horizon when the camera tilts
  float haze = smoothstep(.0, 1., (dist/D - 1.) * .9) * smoothstep(0., .6, uTilt);
  c = mix(c, vec3(.55,.66,.78), clamp(haze*.55, 0., .6));
  // ---------- weather in the air ----------
  if (uWxOn > .5 || uWinter > .001) {
    float hz = clamp(dist/D - .6, 0., 1.5);                         // thicker with distance from the eye
    // storms: brooding dark with lightning flashing inside random cells
    c *= 1. - WA.g*.32*wvis;
    if (WA.g > .01) {
      // lightning: a soft flash around a random spot inside the cell, fading well before the cell edge
      vec2 cidU = floor(uv*uWxN), cid = vec2(mod(cidU.x, uWxN.x), cidU.y), csz = SZ/uWxN; float ft = floor(t*7.);
      vec2 fc = (cidU + .3 + .4*vec2(h21(cid + ft + 1.3), h21(cid + ft + 5.1))) * csz;
      float fall = smoothstep(min(csz.x, csz.y)*.28, 2., length(p - fc));
      float fl = step(.93, h21(cid + ft)) * step(.6, h21(cid*1.7 + floor(t*.9)));
      c += vec3(.75,.8,1.) * fl * fall * WA.g * (.35 + .4*wclose) * (.6 + .4*sin(t*60.));
    }
    // fog banks rolling in, denser toward the horizon
    if (WB.b > .01) { float fogn = .6 + .5*fbmP(p*K(.15) + vec2(t*.03, t*.01), lzoom > 1.5 ? 3 : 1, PK(.15));
      c = mix(c, vec3(.78,.8,.82), clamp(WB.b*fogn*(.25 + .55*hz + .2*wclose), 0., .85)*wvis); }
    // sandstorm haze, drifting
    if (WB.r > .01) { float sn = fbmP(p*K(.25) + vec2(t*.25, t*.05), lzoom > 1.5 ? 3 : 1, PK(.25));
      c = mix(c, vec3(.76,.56,.33)*(.75+.5*sn), clamp(WB.r*(.25 + .45*sn + .25*hz), 0., .8)*wvis); }
    // heatwave: warm grade and shimmering air
    c *= mix(vec3(1.), vec3(1.08,1.,.86), WB.g*wvis);
    c += vec3(.06,.04,.0) * sin(p.y*9. + t*6. + sin(p.x*(6.2832*floor(3.*SZ.x/6.2832+.5)/SZ.x)+t)*2.) * WB.g * wclose;
    // blizzard white-out
    c = mix(c, vec3(.88,.91,.96), clamp(WA.a*(.3 + .35*hz)*wvis, 0., .75));
    // ash clouds
    c = mix(c, vec3(.32,.31,.3), clamp(WB.a*(.2 + .3*hz), 0., .6)*wvis);
    // radiation storm: sickly green glow
    if (WC.g > .01) c += vec3(.15,.4,.05) * WC.g * (.4 + .6*fbmP(p*K(.6) + vec2(t*.3,0.), 2, PK(.6))) * .5 * wvis;
    // falling particles up close (screen space)
    if (wclose > .01 && uQ > .25) {
      float rainA = clamp(wet, 0., 1.);
      vec2 rp = vec2(sc.x + sc.y*.22, sc.y);
      float streak = pow(vn(vec2(rp.x*.55, rp.y*.018 - t*9.)), 14.);
      c = mix(c, vec3(.75,.82,.9), streak*rainA*wclose*.9);
      float sn1 = flakes(sc, vec2(18. + 60.*WA.a, 45. - 15.*WA.a), 7., .06 + .1*WA.a);
      c = mix(c, vec3(.97,.98,1.), sn1*clamp(WA.b + WA.a*1.5, 0., 1.)*wclose);
      float sd = flakes(sc, vec2(120., 12.), 3., .12);
      c = mix(c, vec3(.85,.65,.4), sd*WB.r*wclose*.8);
      float af = flakes(sc + 41., vec2(10., 22.), 5., .08);
      c = mix(c, vec3(.22,.21,.2), af*clamp(WB.a, 0., 1.)*wclose);
    }
    // nuclear winter: cold, grey, desaturated world with drifting ash and snow everywhere
    if (uWinter > .001) {
      // the land and sea were already graded; here only a gentle cold veil and haze toward the horizon,
      // so every nation stays readable
      c *= mix(vec3(1.), vec3(.93,.95,1.), uWinter);
      c = mix(c, vec3(.46,.45,.45), uWinter*.22*clamp(hz - .2, 0., 1.));
      if (uQ > .25) {
        float wf = flakes(sc + 13., vec2(14., 26.), 6., .03 + .05*uWinter);
        float wa = flakes(sc + 97., vec2(-8., 16.), 4., .03 + .04*uWinter);
        float fz = .3 + .7*smoothstep(1., 4., lzoom);   // sparse when zoomed out, a real snowfall up close
        c = mix(c, vec3(.92,.94,.97), wf*uWinter*.55*fz);
        c = mix(c, vec3(.2,.19,.18), wa*uWinter*.45*fz);
      }
    }
  }
  // subtle filmic curve
  c = c*(1.+c*.12)/(1.+c*.1);
  frag = vec4(pow(c, vec3(.95)), 1.);
}`;

function decodeHi() {
  const bin = atob(HI_LAND); const W = MAP_W * HI_SCALE, H = MAP_H * HI_SCALE;
  const out = new Uint8Array(W * H); let p = 0, cur = 0, i = 0;
  while (i < bin.length) {
    let v = 0, s = 0, b;
    do { b = bin.charCodeAt(i++); v |= (b & 127) << s; s += 7; } while (b & 128);
    if (cur) out.fill(255, p, p + v); p += v; cur ^= 1;
  }
  return { out, W, H };
}

export class GLMap {
  constructor(canvas, world, oceanDist, baseColors) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.cv = canvas; this.W = MAP_W; this.H = MAP_H;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {}; for (const n of ['uLand', 'uTerr', 'uOcean', 'uOwn', 'uPal', 'uRes', 'uCam', 'uOff', 'uDpr', 'uZoom', 'uTime', 'uHover', 'uTilt', 'uF', 'uLift', 'uWx', 'uWxN', 'uWinter', 'uWxOn', 'uQ', 'uSteps', 'uClim', 'uClimN', 'uClimOn', 'uSumN']) this.u[n] = gl.getUniformLocation(pr, n);
    // adaptive quality: resolution scale + shader tier, driven by measured frame time
    this.pref = 'auto'; this.scale = 1; this.tier = 2; this.ema = 16; this._calm = 0; this._q = { scale: 1, tier: 2, ms: 16, pref: 'auto' };
    try { const sp = localStorage.getItem('fc_gfx'); if (sp === 'high' || sp === 'low' || sp === 'auto') this.setQualityPref(sp); } catch (e) {}
    this.ownY0 = 0; this.ownY1 = MAP_H - 1;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const tex = (unit, w, h, fmt, ifmt, data, linear) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.UNSIGNED_BYTE, data);
      const f = linear ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);   // the world wraps east-west
      return t;
    };
    const hi = decodeHi();
    this.hi = hi; this.landTex = tex(0, hi.W, hi.H, gl.RED, gl.R8, hi.out, true);
    // terrain color + elevation
    const N = MAP_W * MAP_H, terr = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) {
      terr[i * 4] = baseColors[i * 3]; terr[i * 4 + 1] = baseColors[i * 3 + 1]; terr[i * 4 + 2] = baseColors[i * 3 + 2];
      terr[i * 4 + 3] = Math.min(255, Math.max(0, world.elev[i] * 230));
    }
    this.terr = terr; this.terr0 = terr.slice(); this.terrTex = tex(1, MAP_W, MAP_H, gl.RGBA, gl.RGBA8, terr, true);
    const od = new Uint8Array(N); for (let i = 0; i < N; i++) od[i] = Math.min(255, oceanDist[i] * 6);
    {
      // the caller's distance field stops at the map's left/right edge; redo a band around the date line with wrap
      const B = 64, bw = 2 * B, d = new Uint8Array(bw * MAP_H).fill(255), qu = new Int32Array(bw * MAP_H); let qh = 0, qt = 0;
      const col = bx => bx < B ? MAP_W - B + bx : bx - B;
      for (let y = 0; y < MAP_H; y++) for (let bx = 0; bx < bw; bx++) if (world.terrain[y * MAP_W + col(bx)]) { d[y * bw + bx] = 0; qu[qt++] = y * bw + bx; }
      while (qh < qt) {
        const j = qu[qh++], nd = d[j] + 1; if (nd > 60) continue; const bx = j % bw, y = (j / bw) | 0;
        if (bx > 0 && d[j - 1] > nd) { d[j - 1] = nd; qu[qt++] = j - 1; }
        if (bx < bw - 1 && d[j + 1] > nd) { d[j + 1] = nd; qu[qt++] = j + 1; }
        if (y > 0 && d[j - bw] > nd) { d[j - bw] = nd; qu[qt++] = j - bw; }
        if (y < MAP_H - 1 && d[j + bw] > nd) { d[j + bw] = nd; qu[qt++] = j + bw; }
      }
      for (let y = 0; y < MAP_H; y++) for (let bx = 4; bx < bw - 4; bx++) { const i = y * MAP_W + col(bx); od[i] = Math.min(od[i], Math.min(255, d[y * bw + bx] * 6)); }
    }
    this.od = od; this.odTex = tex(2, MAP_W, MAP_H, gl.RED, gl.R8, od, true);
    this.landF = new Uint8Array(N); for (let i = 0; i < N; i++) this.landF[i] = world.terrain[i] ? 1 : 0;
    this.land0 = this.landF.slice();
    this.own = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) { this.own[i * 4 + 3] = world.terrain[i] ? 255 : 0; this.own[i * 4 + 2] = world.region[i]; }
    this.ownTex = tex(3, MAP_W, MAP_H, gl.RGBA, gl.RGBA8, this.own, false);
    this.pal = new Uint8Array(256 * 4);
    this.palTex = tex(4, 256, 1, gl.RGBA, gl.RGBA8, this.pal, false);
    // weather: 3 stacked bands (see shader), crossfaded on the CPU toward the latest target
    this.wxN = [1, 1]; this.wxCur = new Float32Array(12); this.wxTgt = new Float32Array(12); this.wxBuf = new Uint8Array(12);
    this.wxTex = tex(5, 1, 3, gl.RGBA, gl.RGBA8, this.wxBuf, true); this.wxOn = 0; this.winter = 0;
    this.climTex = tex(6, 1, 2, gl.RGBA, gl.RGBA8, new Uint8Array(8), true); this.climN = [1, 1]; this.climOn = 0;
    this.yearPh = 0; this.yearAt = 0;
    gl.uniform1i(this.u.uClim, 6);
    gl.uniform1i(this.u.uLand, 0); gl.uniform1i(this.u.uTerr, 1); gl.uniform1i(this.u.uOcean, 2); gl.uniform1i(this.u.uOwn, 3); gl.uniform1i(this.u.uPal, 4); gl.uniform1i(this.u.uWx, 5);
    this.dirty = true;
  }
  // upload a sub-rectangle of a full-map CPU array without copying
  _sub(unit, texObj, arr, rowLen, x0, y0, w, h, fmt) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texObj);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, rowLen); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, fmt, gl.UNSIGNED_BYTE, arr);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }
  // Permanent terrain changes from the sim: flat triples [tile, terrainType, elevByte, ...].
  // Craters show as bare scorched earth, sunk land turns to sea (with re-cut coastline and shallows), raised land appears.
  updateTerrain(triples, world) {
    if (!triples || !triples.length) return;
    const W = MAP_W, H = MAP_H, HS = HI_SCALE, terr = this.terr, t0 = this.terr0, landF = this.landF, own = this.own;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, coast = false;
    const LANDC = [null, [118, 150, 84], [46, 100, 48], [140, 138, 100], [132, 120, 104], [226, 196, 136], [214, 222, 228]];
    const flip = [], t0Land = (i) => this.land0[i];
    for (let k = 0; k + 2 < triples.length; k += 3) {
      const i = triples[k], ty = triples[k + 1], eb = triples[k + 2];
      if (i < 0 || i >= W * H) continue;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
      const q = i * 4, was = landF[i], now = ty ? 1 : 0;
      terr[q + 3] = Math.max(0, Math.min(255, eb));
      if (!now) { terr[q] = 34; terr[q + 1] = 92; terr[q + 2] = 128; }
      else if (!was || !t0Land(i)) {
        const c = LANDC[ty] || LANDC[1]; terr[q] = c[0]; terr[q + 1] = c[1]; terr[q + 2] = c[2];
      } else {
        // crater: the deeper below the original ground, the more bare, burnt soil shows
        const dig = Math.max(0, Math.min(1, (t0[q + 3] - eb) / 50));
        terr[q] = t0[q] + (78 - t0[q]) * dig; terr[q + 1] = t0[q + 1] + (64 - t0[q + 1]) * dig; terr[q + 2] = t0[q + 2] + (50 - t0[q + 2]) * dig;
      }
      if (was !== now) { landF[i] = now; flip.push(i); coast = true; own[q + 3] = now ? 255 : 0; if (!now) { own[q] = 0; own[q + 1] = 0; } }
    }
    if (x1 < 0) return;
    this._sub(1, this.terrTex, terr, W, x0, y0, x1 - x0 + 1, y1 - y0 + 1, this.gl.RGBA);
    if (!coast) return;
    if (!this.dirty) { this.dirty = true; this.ownY0 = y0; this.ownY1 = y1; } else { this.ownY0 = Math.min(this.ownY0, y0); this.ownY1 = Math.max(this.ownY1, y1); }
    // re-cut the hi-res coastline: bilinear of the 4 surrounding tile land flags gives rounded shores
    const hi = this.hi.out, HW = W * HS;
    const lf = (x, y) => (y < 0 || y >= H) ? 0 : landF[y * W + ((x % W) + W) % W];
    for (const i of flip) {
      const x = i % W, y = (i / W) | 0;
      for (let sy = 0; sy < HS; sy++) for (let sx = 0; sx < HS; sx++) {
        const u = x + (sx + 0.5) / HS - 0.5, v = y + (sy + 0.5) / HS - 0.5;
        const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy;
        const val = (lf(ix, iy) * (1 - fx) + lf(ix + 1, iy) * fx) * (1 - fy) + (lf(ix, iy + 1) * (1 - fx) + lf(ix + 1, iy + 1) * fx) * fy;
        const self = landF[i];
        // keep the tile's own state dominant so a lone sunk tile still reads as water
        hi[(y * HS + sy) * HW + x * HS + sx] = Math.round(255 * (self ? Math.max(val, 0.62) : Math.min(val, 0.38)));
      }
    }
    this._sub(0, this.landTex, hi, HW, x0 * HS, y0 * HS, (x1 - x0 + 1) * HS, (y1 - y0 + 1) * HS, this.gl.RED);
    // ocean distance (shallows, foam) recomputed in a window around the change
    const M = 24, wx0 = Math.max(0, x0 - M), wy0 = Math.max(0, y0 - M), wx1 = Math.min(W - 1, x1 + M), wy1 = Math.min(H - 1, y1 + M);
    const ww = wx1 - wx0 + 1, wh = wy1 - wy0 + 1, d = new Uint8Array(ww * wh).fill(255), qu = new Int32Array(ww * wh); let qh = 0, qt = 0;
    for (let yy = 0; yy < wh; yy++) for (let xx = 0; xx < ww; xx++) if (landF[(wy0 + yy) * W + wx0 + xx]) { d[yy * ww + xx] = 0; qu[qt++] = yy * ww + xx; }
    while (qh < qt) {
      const j = qu[qh++], nd = d[j] + 1; if (nd > 60) continue; const xx = j % ww, yy = (j / ww) | 0;
      if (xx > 0 && d[j - 1] > nd) { d[j - 1] = nd; qu[qt++] = j - 1; }
      if (xx < ww - 1 && d[j + 1] > nd) { d[j + 1] = nd; qu[qt++] = j + 1; }
      if (yy > 0 && d[j - ww] > nd) { d[j - ww] = nd; qu[qt++] = j - ww; }
      if (yy < wh - 1 && d[j + ww] > nd) { d[j + ww] = nd; qu[qt++] = j + ww; }
    }
    const I = 12, ix0 = Math.max(wx0, x0 - I), iy0 = Math.max(wy0, y0 - I), ix1 = Math.min(wx1, x1 + I), iy1 = Math.min(wy1, y1 + I);
    for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) {
      const dv = d[(y - wy0) * ww + x - wx0], i = y * W + x;
      this.od[i] = Math.min(255, (dv === 255 ? 60 : dv) * 6);
    }
    this._sub(2, this.odTex, this.od, W, ix0, iy0, ix1 - ix0 + 1, iy1 - iy0 + 1, this.gl.RED);
  }
  // Weather grid from the sim ({ cw, ch, cells: type ids into WEATHER }) plus nuclear winter 0..1.
  // Effects crossfade over a few seconds in draw().
  setWeather(wx, winter = this.winter) {
    if (typeof winter === 'number') this.winter = Math.max(0, Math.min(1, winter));
    if (!wx) return;
    if (wx.clim && wx.clim !== this._climSrc) this.setClimate(wx.clim);
    if (typeof wx.sp === 'number') { this.yearPh = wx.sp; this.yearAt = performance.now(); }
    if (!wx.cells || !wx.cw || !wx.ch) return;
    const cw = wx.cw, ch = wx.ch, n = cw * ch * 12;
    if (this.wxN[0] !== cw || this.wxN[1] !== ch) {
      this.wxN = [cw, ch]; this.wxCur = new Float32Array(n); this.wxTgt = new Float32Array(n); this.wxBuf = new Uint8Array(n);
      const gl = this.gl; gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.wxTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cw, ch * 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.wxBuf); this._wxFirst = true;
    }
    // effect vector per kind: [rain, storm, snow, blizzard, sand, heat, fog, ash, monsoon, radglow]
    const FX = {
      clear: [], sunny: [], rain: [1], drizzle: [.5], storm: [1, 1], thunderstorm: [1, 1], hurricane: [1, 1, 0, 0, 0, 0, .3], typhoon: [1, 1, 0, 0, 0, 0, .3], cyclone: [1, 1, 0, 0, 0, 0, .3],
      snow: [0, 0, 1], blizzard: [0, .2, 1, 1], sandstorm: [0, 0, 0, 0, 1], dust: [0, 0, 0, 0, .6], heatwave: [0, 0, 0, 0, 0, 1], drought: [0, 0, 0, 0, .2, .8],
      fog: [0, 0, 0, 0, 0, 0, 1], mist: [0, 0, 0, 0, 0, 0, .6], monsoon: [1, .35, 0, 0, 0, 0, .15, 0, 1], ashfall: [0, 0, 0, 0, 0, 0, .2, 1], ash: [0, 0, 0, 0, 0, 0, .2, 1],
      acidrain: [1, .2, 0, 0, 0, 0, 0, .2, 0, .6], radstorm: [.6, .5, 0, 0, 0, 0, 0, .4, 0, 1], fallout: [0, 0, 0, 0, 0, 0, 0, .6, 0, 1], frost: [0, 0, .6], hail: [.6, .6, .3],
    };
    const fx = (WEATHER || []).map(w => FX[w.key] || []);
    const band = cw * ch * 4, tg = this.wxTgt;
    for (let c = 0; c < cw * ch; c++) {
      const v = fx[wx.cells[c]] || [], cx = c % cw, cy = (c / cw) | 0;
      for (let k = 0; k < 10; k++) {
        const b = (k / 4) | 0, ch4 = k % 4;
        tg[b * band + (cy * cw + cx) * 4 + ch4] = v[k] || 0;
      }
    }
    if (this._wxFirst) { this.wxCur.set(tg); this._wxFirst = false; }
    this.wxOn = 1; this.wxDirty = true;
  }
  // Climate grid from the weather snapshot ({ w, h, cells: ids into weather.js CLIMATES }). Uploaded once and cached.
  // Two stacked bands: [tint r,g,b, strength] and [seasonal snow, winter-dry browning, summer-dry browning, permanent ice].
  setClimate(clim) {
    if (!clim || !clim.cells || !clim.w || !clim.h) return;
    this._climSrc = clim;
    const keys = (WXM.CLIMATES || DEFAULT_CLIM).map(c => typeof c === 'string' ? c : c?.key);
    const W = clim.w, H = clim.h, band = W * H * 4, buf = new Uint8Array(band * 2);
    for (let c = 0; c < W * H; c++) {
      const P = CLIM_LOOK[keys[clim.cells[c]]]; if (!P) continue;
      for (let k = 0; k < 4; k++) { buf[c * 4 + k] = Math.round(P[k] * 255); buf[band + c * 4 + k] = Math.round(P[4 + k] * 255); }
    }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.climTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H * 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    this.climN = [W, H]; this.climOn = 1;
  }
  _stepWeather(dt) {
    if (!this.wxDirty) return;
    const cur = this.wxCur, tg = this.wxTgt, buf = this.wxBuf, r = Math.min(1, dt * 0.5); let moving = false;
    for (let i = 0; i < cur.length; i++) {
      const d = tg[i] - cur[i]; if (Math.abs(d) > 0.004) { cur[i] += d * r + Math.sign(d) * 0.002; moving = true; } else cur[i] = tg[i];
      buf[i] = Math.round(Math.max(0, Math.min(1, cur[i])) * 255);
    }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.wxTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.wxN[0], this.wxN[1] * 3, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    if (!moving) this.wxDirty = false;
  }
  setTile(i, owner, scorched, rad) {
    const k = i * 4, o = owner + 1, g = scorched ? 255 : rad ? 120 : 0;
    if (this.own[k] === o && this.own[k + 1] === g) return;
    this.own[k] = o; this.own[k + 1] = g;
    const y = (i / MAP_W) | 0;
    if (!this.dirty) { this.dirty = true; this.ownY0 = this.ownY1 = y; }
    else { if (y < this.ownY0) this.ownY0 = y; if (y > this.ownY1) this.ownY1 = y; }
  }
  // 'auto' adapts resolution and shader detail to the frame rate; 'high' and 'low' pin them
  setQualityPref(pref) {
    if (pref !== 'high' && pref !== 'low') pref = 'auto';
    this.pref = pref;
    if (pref === 'high') { this.scale = 1; this.tier = 2; }
    if (pref === 'low') { this.scale = 0.75; this.tier = 0; }
    if (pref === 'auto') { this.scale = 1; this.tier = 2; }
    try { localStorage.setItem('fc_gfx', pref); } catch (e) {}
    this._q = { scale: this.scale, tier: this.tier, ms: Math.round(this.ema * 10) / 10, pref };
  }
  get quality() { return this._q; }
  _adapt(frameMs) {
    if (frameMs > 0 && frameMs < 1500) { const fm = Math.min(frameMs, 40); this.ema += (fm - this.ema) * 0.08; this._calm += fm; }
    if (this.pref === 'auto') {
      // A 60 Hz screen delivers ~16.7 ms frames, so "fast" must mean below ~19 ms (the old 12 ms bar meant quality never came back).
      // Step down only after a full second of genuinely slow frames, and never below tier 1 / 75% resolution in auto:
      // blur and missing shading look much worse than a few lost frames.
      if (this.ema > 26 && this._calm > 1000) {
        if (this.tier > 1) this.tier--; else if (this.scale > 0.75) this.scale = Math.max(0.75, +(this.scale - 0.125).toFixed(3));
        this._calm = 0;
      } else if (this.ema < 19 && this._calm > 2000) {
        if (this.scale < 1) this.scale = Math.min(1, +(this.scale + 0.125).toFixed(3)); else if (this.tier < 2) this.tier++;
        this._calm = 0;
      }
    }
    this._q = { scale: this.scale, tier: this.tier, ms: Math.round(this.ema * 10) / 10, pref: this.pref };
  }
  setPalette(players, me) {
    const p = this.pal; p.fill(0);
    for (const q of players) {
      const k = (q.id + 1) * 4; if (k >= p.length) continue;
      p[k] = q.color[0]; p[k + 1] = q.color[1]; p[k + 2] = q.color[2];
      p[k + 3] = q.id === me ? 255 : (q.allies?.includes(me) ? 170 : 80);
    }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.palTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
  }
  draw(cam, off, time, hoverOwner, tilt, f, lift = 0) {
    const gl = this.gl;
    const raw = this._lastT === undefined ? 0.016 : Math.max(0, time - this._lastT); this._lastT = time;
    const dt = Math.min(0.25, raw);
    this._adapt(raw * 1000);
    // render at a dynamic fraction of the screen's pixels; CSS size stays the screen size so the overlay lines up
    const dpr = Math.min(2, devicePixelRatio || 1) * this.scale;
    const w = Math.max(1, Math.round(innerWidth * dpr)), h = Math.max(1, Math.round(innerHeight * dpr));
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    if (this.cv.style.width !== innerWidth + 'px' || this.cv.style.height !== innerHeight + 'px') { this.cv.style.width = innerWidth + 'px'; this.cv.style.height = innerHeight + 'px'; }
    gl.viewport(0, 0, w, h);
    this._stepWeather(dt);
    if (this.dirty) {
      // upload only the band of rows that changed since the last frame
      const y0 = this.ownY0, rows = this.ownY1 - y0 + 1;
      this._sub(3, this.ownTex, this.own, MAP_W, 0, y0, MAP_W, rows, gl.RGBA); this.dirty = false;
    }
    const steps = this.tier >= 2 ? 56 : this.tier === 1 ? 36 : 22;
    gl.uniform1f(this.u.uQ, this.tier / 2); gl.uniform1i(this.u.uSteps, steps);
    gl.uniform2f(this.u.uRes, innerWidth, innerHeight); gl.uniform1f(this.u.uDpr, dpr);
    gl.uniform2f(this.u.uCam, ((cam.x % MAP_W) + MAP_W) % MAP_W, cam.y); gl.uniform2f(this.u.uOff, off[0], off[1]);
    gl.uniform1f(this.u.uZoom, cam.z); gl.uniform1f(this.u.uTime, time); gl.uniform1i(this.u.uHover, hoverOwner + 1); gl.uniform1f(this.u.uTilt, tilt); gl.uniform1f(this.u.uF, f); gl.uniform1f(this.u.uLift, lift);
    gl.uniform2f(this.u.uWxN, this.wxN[0], this.wxN[1]); gl.uniform1f(this.u.uWinter, this.winter); gl.uniform1f(this.u.uWxOn, this.wxOn);
    // the year keeps turning between weather updates: 2400 ticks = 240 s per year
    const ph = this.yearPh + (this.yearAt ? (performance.now() - this.yearAt) / 240000 : 0);
    gl.uniform2f(this.u.uClimN, this.climN[0], this.climN[1]); gl.uniform1f(this.u.uClimOn, this.climOn); gl.uniform1f(this.u.uSumN, Math.sin(2 * Math.PI * ph));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
