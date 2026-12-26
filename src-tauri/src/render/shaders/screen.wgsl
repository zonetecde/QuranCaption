// Écran en coordonnées du projet. Les huit réglages sont ordonnés par le catalogue TypeScript.
struct Params {
    rect: vec4f, clip: vec4f, size: vec4f, fx: vec4f,
    tint: vec4f, a: vec4f, b: vec4f, options: vec4f, camera: vec4f, media:vec4f, platePose:vec4f, mode:vec4f, angles:vec4f
}
@group(0) @binding(0) var<uniform> u: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linear_filter: sampler;
@group(0) @binding(5) var nature: texture_2d<f32>;
@group(0) @binding(4) var plate: texture_2d<f32>;
@group(0) @binding(3) var protection: texture_2d<f32>;

/// Sommets du rectangle en bande.
fn corner(n:u32)->vec2f { return vec2f(f32(n&1u),f32(n>>1u)); }

/// Une passe couvre le tampon pour préserver également le pourtour du lecteur.
@vertex fn vs(@builtin(vertex_index) n:u32)->@builtin(position) vec4f {
    return vec4f(corner(n)*2.0-1.0,0.,1.);
}

struct Halo { @builtin(position) pos:vec4f, @location(0) local:vec2f, @location(1) extent:vec2f, @location(2) visible:f32 }

/// Même transformation par glyphe que text.wgsl, y compris les déformations animées.
@vertex fn glyph(@builtin(vertex_index) n:u32,@location(0) box_rect:vec4f,
    @location(2) tr:vec4f,@location(3) ink:vec4f,@location(4) style:vec4f,@location(6) motion:vec4f)->Halo {
    let half=box_rect.zw*0.5;
    let local=(2.*corner(n)-1.)*(half+u.options.z+12.);
    let at=tr.xy+mat2x2f(tr.z,tr.w,-tr.w+motion.x,tr.z+motion.y)*(box_rect.xy+half+local);
    let uv=(u.rect.xy+u.rect.zw*at/u.size.xy)/u.size.zw;
    // Exclure les aplats du sous-titre, notamment les fonds étendus à toute la largeur.
    let visibility=select(0.,clamp(ink.a*12.,0.,1.),style.x>0.);
    return Halo(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),local,half,visibility);
}

/// Distance euclidienne au glyphe, réunie par maximum sans bord rectangulaire.
@fragment fn halo(i:Halo)->@location(0) f32 {
    let d=length(max(abs(i.local)-i.extent,vec2f(0.)));
    return i.visible*(1.-smoothstep(6.,12.+u.options.z,d));
}

/// Clé entière stable de la cellule sur les différents backends.
fn cellKey(p:vec2f)->u32 {
    let k=bitcast<vec2u>(vec2i(floor(p)));
    return k.x*1597334677u+k.y*3812015801u+u32(u.fx.w)*1013904223u;
}

/// Mélange la clé commune aux échantillons de bruit.
fn cellValue(key:u32)->f32 {
    var h=key;
    h=(h^(h>>16u))*2246822519u;
    h=(h^(h>>13u))*3266489917u;
    return f32(h^(h>>16u))/4294967296.;
}

/// Hachage des coordonnées d'une cellule.
fn hash(p:vec2f)->f32 {
    return cellValue(cellKey(p));
}

/// Bruit de valeur interpolé, continu même aux frontières des cellules.
fn noise(p:vec2f)->f32 {
    let f=fract(p);
    let s=f*f*(3.-2.*f);
    // Les trois cellules voisines partagent le même calcul de grille et de graine.
    let top=cellKey(p);
    let bottom=top+3812015801u;
    return mix(mix(cellValue(top),cellValue(top+1597334677u),s.x),
               mix(cellValue(bottom),cellValue(bottom+1597334677u),s.x),s.y);
}

/// Quatre octaves désaxées pour les volumes de brume et de lumière.
fn cloud(p:vec2f)->f32 {
    let m=mat2x2f(1.63,1.27,-1.27,1.63);
    let q=m*p+26.;
    let r=m*q-13.;
    return noise(p)*.52+noise(q)*.27+noise(r)*.14+noise(m*r)*.07;
}

/// Les calculs de couleur suivent le domaine de scene.wgsl, y compris sur une surface sRGB.
fn encoded(c:vec3f)->vec3f {
    if u.options.w==0. {return c;}
    return select(c*12.92,1.055*pow(c,vec3f(1./2.4))-.055,c>vec3f(.0031308));
}

/// Lecture confinée au projet avec rejet des copies déplacées de glyphes protégés.
fn sample_at(uv:vec2f,base:vec3f)->vec3f {
    let pixel=clamp(u.rect.xy+uv*u.rect.zw,max(u.rect.xy,u.clip.xy)+.5,min(u.rect.xy+u.rect.zw,u.clip.zw)-.5);
    let at=pixel/u.size.zw;
    let color=encoded(textureSampleLevel(source,linear_filter,at,0.).rgb);
    if u.options.y<=0. {return color;}
    return mix(color,base,u.options.y*textureSampleLevel(protection,linear_filter,at,0.).r);
}

/// Pluie sur vitre. Principe des nappes décalées de godotshaders.com/shader/raindrops-on-glass/ (CC0).
/// Les gouttes fixes grossissent, les filets effacent la condensation et laissent de petites perles.
fn water(p:vec2f, t:f32, moving:bool)->vec4f {
    let a=u.a;
    let b=u.b;
    let scale=select(42.,12.,moving)/(.58+a.y);
    var grid=p*scale;
    let col=hash(vec2f(grid.x,39));
    let clock=t*(.16+.26*col)+col*8.;
    if moving {
        grid.y=grid.y*.165-clock+.115*sin(clock*6.28);
    }
    let id=floor(grid);
    let key=hash(id);
    let f=fract(grid)-.5;
    let age=fract(.19*t+hash(id+71.));
    let life=select(smoothstep(0.,.16,age)*(1.-smoothstep(.76,1.,age)),1.,moving);
    let visible=step(hash(id+31.),a.x*1.23)*life*select(1.,1.-smoothstep(.76,.99,abs(f.y)*2.),moving);
    if visible==0. {return vec4f(0.);}
    var d=f-(vec2f(hash(id+7.),hash(id+15.))-.5)*.54;
    var trail=0.;
    let radius=(.046+.161*key*key)*(.35+.65*life);
    if moving {
        d.y=f.y*6.-1.9;
        d.x+=.12*b.y*sin(p.y*38.+8.*col)+.028*sin(p.y*116.+key*17.);
        trail=(1.-smoothstep(0.,.05+radius,abs(d.x)))*(1.-smoothstep(.1,.12+a.w*4.6,-d.y))*step(0.,-d.y);
    }
    let beads=p.y*scale*2.7+col*13.;
    let bead=vec2f(d.x+.035*(hash(vec2f(beads,col))-.5),(fract(beads)-.5)*.37);
    var n=d/radius;
    if moving && d.y < -radius {
        n=bead/max(.004,(.017+.04*hash(vec2f(col,beads+9.)))*trail);
        if trail<.12 { n=vec2f(2.); }
    }
    n.y*=select(.96,.81,moving);
    n.x*=1.+b.y*(.19*n.y+.055*sin(n.y*7.+key*8.));
    let wet=(1.-smoothstep(.82,1.,length(n)))*visible;
    return vec4f(clamp(n,vec2f(-1.),vec2f(1.))*wet,wet,trail*visible);
}

/// Réfraction en lentille, bords sombres, éclat du ciel et flou de la vitre.
fn glass(uv:vec2f,p:vec2f,aspect:vec2f,t:f32,base:vec3f)->vec3f {
    let fall=water(p,t,true);
    let small=water(p+17.,t,false)*(1.-fall.w);
    let drop=small*(1.-fall.z)+fall;
    let wet=drop.z;
    let n=drop.xy;
    let blur=u.b.x*(1.-max(wet,drop.w))*.008/aspect;
    let shift=-n*u.a.z*(.075+.13*fall.z)/aspect;
    var c=sample_at(uv+shift,base);
    if u.b.x>0. {
        c=(c*2.+sample_at(uv+shift+blur,base)+sample_at(uv+shift-blur,base)
          +sample_at(uv+shift+vec2f(-blur.x,blur.y),base)+sample_at(uv+shift+vec2f(blur.x,-blur.y),base))/6.;
    }
    c=mix(c,u.tint.rgb,.18*u.b.w*(1.-max(wet,fall.w)));
    let edge=smoothstep(.35,.91,length(n));
    let sun=exp(-19.*dot(n+vec2f(.28,.48),n+vec2f(.28,.48)));
    return c*(1.-wet*(.21+edge*.62))+wet*u.tint.rgb*u.b.z*(sun+edge*max(0.,n.y)*1.24+.14*(1.-n.y));
}

/// Trois plans en parallaxe. Les centres restent à l'intérieur des cellules en mouvement.
fn particles(p:vec2f,t:f32,k:i32,aspect:vec2f)->vec3f {
    let a=u.a;
    let b=u.b;
    var sum=vec3f(0.);
    for(var i=0;i<3;i++){
        let z=f32(i)*.5;

        let speed=(.55+z*z*1.35);
        var q=p;
        var scale=16.-z*7.;
        var size=a.y;
        var wind=a.z;
        var count=a.x;
        var flutter=a.w;
        switch k {
            case 0: {
                let angle=(a.w-.5)*2.6;
                q=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle))*q;
                q.y-=t*(.68+z*b.x*1.28);
                q.x*=2.6;
                scale=12.-z*5.;
            }
            case 2: { q.y-=t*.087*speed; flutter=b.y; }
            case 4: {
                let angle=(b.y-.5)*6.283;
                q+=vec2f(sin(angle),cos(angle))*t*.026*speed;
                wind=b.w; flutter=b.x;
                size=mix(a.y*.5,a.z,z);
            }
            case 5: {scale=21.-10.*z;wind=.5;flutter=0.;}
            case 7: {scale=6.-z*3.;q.y+=t*.035*speed;wind=b.y;flutter=.3;}
            case 12: {scale=10.-z*4.;wind=.5;q.y+=t*.024*speed;}
            case 14: {scale=9.-z*3.;q.y-=t*.113*speed;flutter=b.y;}
            default: { q.y+=t*.14*speed; flutter=b.x; }
        }
        if k!=0 {
            q.x-=t*speed*(wind-.5)*select(.14,.28,k==14);
            q.x+=flutter*.019*sin(q.y*9.+t*.73+z*13.);
        }
        q=q*scale+z*107.;
        // Décaler les rangées sans couper les halos au passage d’une cellule à la suivante.
        if k==4 || k==5 || k==12 || k==17 {
            q.x+=hash(vec2f(q.y,37.));
        }
        let key=hash(q);
        if key>count*select(.91,.54,k==7 || k==12 || k==14 || k==5 || k==4 || k==17) {continue;}
        let rnd=hash(q+17.);
        let phase=rnd*63.+t*(.57+key);
        let pulse=.5+.5*sin(phase);
        var d=fract(q)-.5+(vec2f(rnd,hash(q+23.))-.5)*select(.62,.27,k==7);
        if k!=0 && k!=5 { d+=.1*flutter*vec2f(sin(phase),cos(phase*1.3)); }
        let r=length(d);
        let rad=(.012+.055*size)*(.48+rnd)*(.65+.62*z);
        var v=0.;
        var color=u.tint.rgb;
        switch k {
            case 0: {
                let h=.045+a.z*.27;
                let width=.006+a.y*.036+b.y*.02;
                v=(1.-smoothstep(0.,width,abs(d.x)))*(1.-smoothstep(.0,h,abs(d.y)))*(.4+rnd)*(.6+b.x*z);
            }
            case 2: {
                let radius=rad*(.58+a.w*z);
                let blur=.3+z*z*b.x*2.;
                v=(1.-smoothstep(radius*.5,radius*(1.+blur),r))*(.48+.38*rnd+.3*z)/(1.+blur*.3);
            }
            case 5: {
                let rays=exp(-min(abs(d.x),abs(d.y))*150.-r*17.);
                v=(exp(-r*r/(rad*rad*.28))+a.w*.55*exp(-r*13.)+b.y*rays)
                    *(1.-a.z+a.z*pulse)*(.3+rnd*rnd)*(1.-smoothstep(.36*b.x,max(.001,b.x),p.y/aspect.y));
            }
            case 7: {
                let radius=(.03+.22*size)*(.58+rnd*.42)*(.6+z*b.x*.65);
                let dist=r/radius;
                v=(1.-smoothstep(.91-a.z*.54,1.+a.z*.33,dist))*(.39+a.w*exp(-abs(dist-.83)*9.));
                color=mix(color,color.bgr,.4*rnd);
            }
            case 14: {
                let theta=phase*(.2+a.w*2.);
                d=mat2x2f(cos(theta),sin(theta),-sin(theta),cos(theta))*d/(rad*(1.55+b.x*z));
                d.x=d.x/(.26+.54*abs(cos(phase)))-.26*d.y*d.y;
                let edge=abs(d.y)+abs(d.x)*1.48;
                v=(1.-smoothstep(.82,1.06,edge))*(.86+.25*sign(d.x)+.18*pulse);
                color=mix(color,vec3f(.7,.23,.08),rnd*.62);
            }
            default: {
                var core=r;
                if k==17 {core=length(d*vec2f(1.,.92-.68*b.y));}
                let glow=select(a.w,a.z,k==12);
                v=(1.4*exp(-core*core/(rad*rad*.4))+glow*.52*exp(-r*12.));
                if k==12 {v*=pow(pulse,.6+b.x*2.)*smoothstep(.0,.32,p.y-(1.-b.y)*.55);}
                if k==4 {v*=(.15+.62*pulse+z*b.z*.45)*(.24+.87*rnd);}
                if k==17 {v*=.45+pulse*.65;color.g*=.6+rnd;}
            }
        }
        sum+=color*v*(1.-smoothstep(.36,.5,max(abs(d.x),abs(d.y)))*select(1.,0.,k==14));
    }
    return sum;
}

/// Bruit temporel, défauts de pellicule, dérive de synchronisation et ruptures de blocs.
fn analog(uv:vec2f,p:vec2f,t:f32,k:i32,base:vec3f)->vec3f {
    let a=u.a;
    let b=u.b;
    let frame=floor(t*23.);
    let grain=hash(p*1080./(.65+a.x*2.7)+frame*83.)-.5;
    let y=uv.y*490.;
    let line=hash(vec2f(y,frame));
    let scan=.5+.5*cos(y*3.14159);
    let wave=sin(uv.y*13.-t*3.+u.fx.w);
    if k==9 {return vec3f(.5+grain*(.5+a.y)-a.z*scan*.28+a.w*(line-.5)*.49+.12*wave);}
    if k==10 {
        let band=pow(max(0.,cos(uv.y*5.+t*1.7)),64.);
        let dx=a.y*(.003*wave+.004*(line-.5))+b.x*band*.025;
        let pos=uv+vec2f(dx,0.);
        let split=vec2f(a.z*.008,0.);
        var c=sample_at(pos,base);
        c.r=sample_at(pos+split,base).r;
        c.b=sample_at(pos-split,base).b;
        c=mix(c,vec3f(dot(c,vec3f(.3,.55,.15))),b.y*.56);
        return (c*.93+.045)*(1.-scan*a.x*.39)+grain*a.w*.22+band*b.x*line*.44;
    }
    if k==11 {
        let clock=t*(.26+2.6*a.x)+.05;
        let burst=1.-smoothstep(.06+.55*a.y,.16+.55*a.y,fract(clock));
        let id=floor(uv.y*(110.-b.x*99.));
        let rand=hash(vec2f(id,floor(clock*9.)));
        let gate=smoothstep(.22,.65,mix(.68,rand,b.w));
        let dx=burst*gate*((rand-.5)*.24*a.w+wave*.042*b.z);
        let pos=uv+vec2f(dx,0.);
        let split=vec2f(.032*a.z*burst*gate,0.);
        var c=sample_at(pos,base);
        c.r=sample_at(pos+split,base).r;
        c.b=sample_at(pos-split,base).b;
        return c+grain*b.y*gate*burst*.47;
    }
    let old=k==19;
    let scratches=select(a.w,a.y,old);
    let fleck=p*89.+frame*11.;
    let specks=step(1.-a.z*.023,hash(fleck))*exp(-length(fract(fleck)-.5)*7.);
    let x=p.x*190.+floor(t*3.)*9.+sin(t*3.)*.52;
    let scratch=step(1.-scratches*.095,hash(vec2f(x,19)))*exp(-abs(fract(x)-.5)*17.)*noise(vec2f(x*.12,y*.031+frame));
    if old {
        let pos=uv+vec2f(hash(vec2f(frame,0)),hash(vec2f(frame,4)))-.5;
        let c=sample_at(mix(uv,pos,b.x*.009),base);
        let luma=dot(c,vec3f(.3,.59,.11));
        let tone=mix(c,vec3f(luma)*u.tint.rgb,a.x)+.052*a.x;
        return tone*(1.-dot(uv-.5,uv-.5)*a.w*2.+b.y*.092*wave)+grain*.119+specks+scratch;
    }
    return base+grain*(.08+.36*a.y)+specks+scratch;
}

/// Calcule la lumière ajoutée ou la couleur de remplacement pour un effet.
fn render(uv:vec2f,base:vec3f,k:i32,t:f32,aspect:vec2f)->vec3f {
    let p=uv*aspect;
    let a=u.a;
    let b=u.b;
    let tint=u.tint.rgb;
    let seed=u.fx.w*.137;
    switch k {
        case 1: {return glass(uv,p,aspect,t,base);}
        case 3: {
            let at=p*vec2f(2.,4.)/(.36+a.y)+vec2f((.5-b.y)*t*.37,-.036*t);
            let near=cloud(at+cloud(at*1.3+t*.076)*b.x*2.);
            let far=cloud(at*1.9+vec2f(.045*t,14.));
            let v=mix(near,far,a.w*.59)*smoothstep(-.36,.47,uv.y-a.z+near*.52);
            return tint*smoothstep(.22-a.x*.34,.97-a.x*.28,v);
        }
        case 6: {
            let delta=(uv-vec2f(a.x,a.y-.08))*aspect;
            let angle=atan2(delta.x,max(.001,delta.y));
            let beam=angle*(9.+b.x*53.)+sin(t*.38+seed)*b.y*3.;
            let rays=mix(noise(vec2f(beam*.66,t*.21)),noise(vec2f(beam*.12,t*.08)),.3+.7*b.z);
            let mist=.35+.95*cloud(p*3.+vec2f(.04*t,.12*t));
            let cone=exp(-angle*angle/(.06+a.z*a.z*3.));
            return tint*cone*exp(-length(delta)/(.12+a.w))*smoothstep(-.03,.04,delta.y)
              *(.07+pow(rays,2.)*1.65)*mist*(.94+.06*sin(t+seed));
        }
        case 8,9,10,11,19: {return analog(uv,p,t,k,base);}
        case 13: {
            let clock=t*(.14+a.x*.68)+.43;
            let key=hash(vec2f(clock,23));
            let dir=normalize(vec2f(2.*a.z-1.,.34));
            let start=vec2f(.08+.84*key,hash(vec2f(clock,8))*b.y*.65)*aspect;
            let at=p-start-dir*(fract(clock)-.25);
            let dist=abs(dot(at,vec2f(-dir.y,dir.x)));
            let x=dot(at,dir);
            let radius=.00065+a.w*.0025;
            let line=exp(-dist/radius)+b.x*exp(-dist/(radius*4.));
            return tint*line*exp(min(x,0.)/(.022+a.y*.16))*(1.-smoothstep(0.,radius,x))
              *smoothstep(.0,.18,fract(clock))*(1.-smoothstep(.53,.81,fract(clock)));
        }
        case 15: {
            let delta=(uv-a.xy)*aspect+vec2f(cos(t*.57+seed),sin(t*.4))*a.w*.32;
            let r=length(delta*vec2f(1.6,.68))/(.18+a.z*1.5);
            return mix(tint,vec3f(1.,.92,.55),exp(-r*r*9.))*exp(-r*r*(3.7-2.6*b.x))*(.7+.26*sin(t*.71+seed));
        }
        case 16: {
            let x=p.x*3.+t*b.x*.24;
            let y=uv.y-a.x+(noise(vec2f(x,t*.15))-.5)*a.z*.65;
            let fold=noise(vec2f(x*5.,t*.3))*.055;
            let strands=noise(vec2f(x*(16.+a.w*64.)+y*4.,t*.46));
            let v=exp(-abs(y+fold)/(.03+a.y*.26))*smoothstep(-.04,.02,-y-fold)*(.41+.76*strands);
            return mix(tint,vec3f(.45,.32,1.),smoothstep(.04,.31,-y))*v;
        }
        case 18: {
            let q=(p+vec2f((.5-b.x)*t*.28,t*.066))*vec2f(11.,25.)/(.35+a.z);
            let ripple=mix(noise(q),noise(q*2.4+t*.12),a.w);
            let amount=exp(-abs(uv.y-a.x)*4.)*a.y*.024;
            return sample_at(uv+vec2f(ripple-.5,noise(q*.6)-.5)*amount/aspect,base);
        }
        default: {return particles(p,t,k,aspect);}
    }
}

/// Éclats de poussière sur des plans fixes dans la salle.
fn motes(eye:vec3f,ray:vec3f)->f32 {
    var light=0.;
    let count=select(6,3,u.options.x>0.);
    for(var i=0;i<count;i++){
        let spacing=2.4;
        let z=(floor(eye.z/spacing)+f32(i)+1.)*spacing;
        let d=(z-eye.z)/ray.z;
        let p=(eye.xy+ray.xy*d)*2.+vec2f(z*32.,u.fx.y*.07);
        let seed=hash(p+u.fx.w);
        let r=length(fract(p)-vec2f(.15+.7*seed,.15+.7*hash(p+37.)));
        let radius=.009+.0015*d;
        let fade=smoothstep(.35,2.,d)*(1.-smoothstep(8.,14.,d));
        light+=fade*step(1.-u.b.z,seed)*(.45*exp(-r*r/(radius*radius))+.09*exp(-22.*r));
    }
    return light;
}

/// Ciel étoilé et nébuleuse lointaine dans la direction du regard.
fn galaxy(q:vec2f)->vec3f {
    let n=cloud(q*4.+u.fx.w);
    let nebula=exp(-6.*abs(q.y-.36*q.x+.21*n-.09));
    let p=q*114.;
    let cell=hash(p);
    let at=fract(p)-.28-.44*vec2f(hash(p+41.),hash(p-16.));
    let radius=.078+min(.14,footprint(1.)*56.);
    let star=step(.956,cell)*exp(-dot(at,at)/(radius*radius))*(.21+.79*hash(p+37.));
    return vec3f(.009,.014,.042)+nebula*n*n*(.51+.91*noise(q*51.))*mix(vec3f(.3,.18,.65),u.tint.rgb,n)+vec3f(star);
}

/// Horizon et plans étagés des dunes.
fn desertNight(eye:vec3f,ray:vec3f)->vec4f {
    let q=ray.xy/ray.z;
    let sun=length(q-vec2f(.28,.155)+.011*eye.xy);
    var c=galaxy(q)*.7+vec3f(.28,.11,.053)*exp(-6.*abs(q.y+.08));
    var transmission=.90-.36*u.b.y;
    if u.fx.x==2. {c*=1.-transmission;}
    c+=u.tint.rgb*(.25*exp(-5.*sun)+1.-smoothstep(.032,.034,sun));
    c+=vec3f(.78,.51,.21)*exp(-14.*sun);
    for(var i=4;i>=0;i--){
        let d=f32(i);
        let depth=4.+5.*d;
        let p=q+vec2f(eye.x,eye.y-.5)/(depth+1.)+vec2f(d*7.,-.03*eye.z/(depth+1.));
        let n=cloud(vec2f(p.x*3.+u.fx.w,d*7.+p.y*2.7));
        let ridge=q.y+.23-.036*d+u.b.x*.13;
        let dune=ridge+.079*sin(p.x*6.+d*23.)+.038*n+.034*sin(11.*p.x+d*.8);
        let sand=noise(p*vec2f(18.,101.)+ridge*2.);
        let ripples=.04*sin(381.*dune+4.*n)*(1.-smoothstep(.001,.006,footprint(1.)));
        let slip=smoothstep(-.032,.017,.087*cos(p.x*6.+d*23.)+.048*cos(11.*p.x+d*.8));
        let shade=(.037+.046*d+.153*slip+.052*cos(p.x*6.+d*23.))*(.69+.38*n+.18*sand+ripples);
        transmission*=smoothstep(-.003,0.,dune);
        c=mix(c,u.tint.rgb*shade+vec3f(.035,.025,.048)+.16*u.tint.rgb*exp(-68.*abs(dune)),1.-smoothstep(-.003,0.,dune));
    }
    return vec4f(c,transmission);
}

/// Dos arrondi d'un volume relié, avec nerfs dorés et cartouche sans texte.
fn binding(uv:vec2f,seed:f32,px:f32)->vec3f {
    let gold=mix(u.tint.rgb,vec3f(1.,.68,.22),.48);
    let dye=mix(vec3f(.041,.15,.167),vec3f(.48,.13,.06),seed);
    let leather=mix(dye,vec3f(.31,.159,.079),smoothstep(.65,.94,seed));
    let r=abs(uv.x-.5);
    let tool=min(abs(abs(uv.y-.5)-.38),abs(abs(uv.y-.5)-.294));
    let emboss=exp(-106.*tool)+.38*exp(-132.*abs(tool-.034));
    let frame=max(r*.38,abs(uv.y-.61));
    let gilt=emboss+exp(-136.*abs(frame-.109))+.59*exp(-54.*abs(frame-.051));
    let spine=.21+.63*(1.-smoothstep(.07,.51,r))+.23*exp(-63.*abs(uv.x-.21));
    let ink=leather*(.79+.41*seed)+gold*gilt*(.24+.54*seed)*(1.-smoothstep(.04,.19,px));
    return ink*spine*(.81+.28*noise(uv*vec2f(11.,56.)+seed));
}

/// Rayonnages, appliques et lames du parquet projetés sur les parois du couloir.
fn library(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let side=select(-2.2,2.2,ray.x>0.);
    let wall=abs(side-eye.x)/max(.001,abs(ray.x));
    let plane=select(0.,4.7,ray.y>0.);
    let d=min(60.,min(wall,abs(plane-eye.y)/max(.001,abs(ray.y))));
    let p=eye+ray*d;
    let unit=fract(p.zy*vec2f(.32,1.7));
    let lamp=vec2f((unit.x-.5)*3.125,p.y-2.27);
    let light=exp(-2.3*length(lamp));
    let wood=vec3f(.33,.145,.061);
    let grain=noise(p.zy*vec2f(48.,3.)+noise(p.zy*4.));
    var c=wood*(.41+.34*grain);
    if wall<=d {
        let board=min(unit.x*3.,unit.y);
        let id=vec2f(p.z*8.3,floor(p.y*1.7));
        let seed=hash(id);
        let book=vec2f(fract(id.x),(unit.y-.109)/(.58+.29*seed));
        if board>.107 {
            c=binding(book,seed,footprint(d))* (1.-smoothstep(.965,1.,book.y));
            c*=smoothstep(.10,.19,board);
        } else {
            c+=tint*(.27*exp(-97.*abs(board-.082))+.19*exp(-87.*abs(board-.016)));
        }
        let bulb=length(lamp*vec2f(1.,.63));
        let brass=abs(max(abs(lamp.x),abs(lamp.y)*.47)-.096);
        c=c*(.77+2.14*light)+tint*(.4*light+1.62*exp(-157.*bulb*bulb)+.64*exp(-142.*brass));
    } else {
        let tile=fract(p.xz*vec2f(1.9,.38)+vec2f(0.,hash(vec2f(p.x*1.9,0.))));
        let edge=min(.5-abs(tile.x-.5),.5-abs(tile.y-.5));
        let plank=noise(p.xz*vec2f(51.,2.8));
        let pool=exp(-.91*length(vec2f(2.2-abs(p.x),lamp.x)));
        c=wood*(.33+.36*plank)*(.43+.57*smoothstep(.0,.018,edge));
        if plane>0. {c*=.46+.33*ornament(p.xz*.87);}
        c+=tint*pool*(.11+.42*plank);
    }
    let air=exp(-d*(.046+.079*u.b.y));
    let glow=exp(-7.*length(ray.xy-vec2f(.0,.032)));
    let through=smoothstep(4.8,6.,d*ray.z);
    return distant(mix(vec3f(.025,.013,.024)+.34*tint*glow,c,air),through);
}

/// Faces taillées, inclusions et pointes des cristaux réfléchis dans le sol.
fn crystals(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let glow=exp(-4.*length(q-vec2f(.19,.21)));
    var room=distant(vec3f(.028,.021,.111)+tint*(.09+.51*glow),.91);
    for(var i=6;i>=0;i--){
        let layer=floor(eye.z/2.5)+1.+f32(i);
        let dz=layer*2.5-eye.z;
        let d=dz/ray.z;
        let p=eye.xy+ray.xy*d;
        let lane=p.x/2.32+.14*hash(vec2f(layer,27.));
        let n=hash(vec2f(lane,layer));
        let y=abs(p.y);
        let x=(fract(lane)-.5)*2.32+.12*(n-.5)*y;
        let span=.36+.41*n;
        let h=y-1.16-2.04*n;
        let roof=h+abs(x)*1.44;
        let side=abs(x)-span;
        let shape=max(side,roof);
        let cut=abs(x+.16*span)-span*.46;
        let bevel=abs(h+.76-.56*x);
        let edge=footprint(d);
        let mist=exp(-d*.061);
        let reflection=mix(u.b.w*.59,1.,smoothstep(-.16,.19,p.y));
        let fade=reflection*smoothstep(.56,2.4,d)*(1.-smoothstep(11.,17.5,dz))*mist;
        let face=select(.16,.42,x>0.)+.21*smoothstep(-edge,edge,cut);
        let sparkle=exp(-54.*min(abs(shape),min(abs(cut),bevel)));
        let facet=mix(tint,vec3f(.49,.31,.99),smoothstep(.0,3.8,y));
        let glint=exp(-14.*length(vec2f(x,h)));
        let sheen=exp(-19.*abs(x-.16+.32*y-.71*n));
        let base=vec3f(.061,.21,.25)*exp(-6.*y);
        let c=base+facet*(face*(.43+.64*noise(p*2.))+.69*sparkle+.27*step(.0,h+.76-.56*x)+.44*sheen);
        let cover=.83*(1.-smoothstep(-edge,edge,shape));
        room=mix(room,vec4f(c,0.),cover*fade);
        room+=vec4f((tint*.56*exp(-49.*abs(shape))+vec3f(1.43*glint))*fade,0.);
    }
    return room;
}

/// Cyclorama mat avec lumière latérale et ombre de contact diffuse.
fn studio(eye:vec3f,ray:vec3f)->vec3f {
    let p=ray.xy/ray.z+vec2f(.063*eye.x,u.b.x*.14);
    let sweep=smoothstep(-.24,-.064,p.y);
    let spot=exp(-3.4*length((p-vec2f(-.27,.39))*vec2f(.94,.73)));
    let pool=exp(-3.*length((p+vec2f(.08,.272))*vec2f(1.,4.)));
    let shadow=exp(-length(vec2f(p.x*4.,(p.y+.238)*38.)));
    let wall=.31+.28*sweep+.34*spot+.33*pool-.26*shadow-.13*length(p);
    return u.tint.rgb*wall+vec3f(.079,.052,.028)*spot;
}

/// Couleur et transmission du fond lointain, avant les objets proches.
fn distant(color:vec3f,through:f32)->vec4f {
    let light=through*(1.-u.b.y*.32);
    return vec4f(color*select(1.,1.-light,u.fx.x==2.),light);
}

/// Rosace octogonale répétée sur les boiseries et les enluminures.
fn ornament(p:vec2f)->f32 {
    let v=abs(fract(p)-.5);
    let star=min(max(v.x,v.y),.707*(v.x+v.y));
    return 1.-smoothstep(.012,.036,min(abs(star-.29),abs(star-.21)));
}

/// Épaisseur d'un pixel projeté, y compris dans les petites vignettes.
fn footprint(d:f32)->f32 {
    return max(.001,d/(u.rect.z*u.a.w));
}

/// Relief éclairé du plâtre, du marbre et des incrustations, en coordonnées du bâtiment.
fn masonry(p:vec2f,base:vec3f,width:f32)->vec3f {
    let n=noise(p*2.7+u.fx.w);
    if width>.023 {return base*(.88+.19*n);}
    let stone=noise(p*13.+n*3.);
    let grain=(noise(p*84.)-.5)*(1.-smoothstep(.006,.026,width));
    let vein=abs(n+.16*stone+.034*grain-.58);
    return base*(.81+.17*n+.12*stone+.16*grain-.2*exp(-62.*vein));
}

/// Coupole nervurée et minarets étagés au fond de la cour.
fn skyline(q:vec2f,sky:vec3f,night:bool)->vec4f {
    let x=abs(q.x);
    let y=q.y;
    let stone=mix(vec3f(.64,.57,.47),u.tint.rgb,.26)*select(1.,.24,night);
    let far=x>.347;
    let axis=select(.276,.419,far);
    let u0=abs(x-axis);
    let tower=step(x,.44);
    let balcony=exp(-430.*abs(y-.167))+exp(-480.*abs(y-.225));
    let shaft=.011-.018*y+.006*balcony+.003*(1.-smoothstep(.078,.08,y));
    let tip=select(.252,.213,far)+max(0.,.071-u0*7.7);
    let edge=1.2*footprint(1.);
    let minaret=(1.-smoothstep(shaft-edge,shaft+edge,u0))*(1.-smoothstep(tip-edge,tip+edge,y));
    let palace=u.fx.z==16.;
    let wing=x>.107;
    let center=vec2f(select(q.x,fract((x-.107)/.124)*.124-.062,wing),y-select(.119,.064,wing));
    let r=select(.107,.061,wing);
    let h=length(center*vec2f(1.,1.16));
    let cap=select(min(r-h,.35-x),.096+.005*smoothstep(.15,.16,abs(fract(x*78.)-.5))-y,palace&&wing);
    let face=select(.058+.021*step(x,.19),.117,!wing)-y;
    let wall=smoothstep(-edge,edge,max(face,cap));
    let nz=sqrt(max(.0,1.-h*h/(r*r)));
    let sheen=.52+.38*center.x/r+.18*nz+.13*exp(-5.*abs(center.x/r-.53));
    let rib=.94+.06*cos(atan2(center.x,nz*r+.0001)*41.);
    let stonework=noise(q*vec2f(278.,471.));
    var facade=stone*(.53+.16*cos(x*42.)+.14*stonework);
    let window=length(vec2f(fract(x*30.+.5)-.5,max(0.,y-.027)*39.));
    let trim=exp(-41.*abs(window-.385));
    facade+=stone*.49*trim;
    let glow=vec3f(1.,.58,.22)*select(.082,.68,night)*(.83+.17*stonework);
    facade=mix(facade,glow*(.59+.41*smoothstep(-.05,.015,y)),(1.-smoothstep(.296,.35,window))*step(-.012,y));
    let windows=length(vec2f(fract(x*70.)-.5,max(.0,y-.09)*75.));
    if y>.068 && y<.11 {
        facade=mix(facade,glow*.68,(1.-smoothstep(.2,.3,windows)));
    }
    let drum=abs(y-.061)+.003*sin(610.*x);
    facade+=stone*(.24*exp(-610.*drum)+.41*exp(-490.*abs(y-.109)));
    if center.y>0. && !(palace&&wing) {facade=mix(vec3f(.19,.28,.31),u.tint.rgb,.27)*sheen*rib*select(1.,.51,night);}
    facade+=.22*stone*exp(-440.*abs(center.y));
    let col=fract(q.x*30.+.5)-.5;
    let lintel=length(vec2f(col,max(.0,y-.034)*27.))-.41;
    if y<.061 {
        let marble=stone*(.69+.22*sin(6.28*col)+.14*stonework);
        facade=mix(facade,marble,smoothstep(-.024,.012,lintel));
        facade+=stone*.31*exp(-39.*abs(lintel-.026));
        facade+=glow*.38*exp(-87.*abs(y-.031))*exp(-12.*abs(col));
    }
    facade+=glow*.52*exp(-94.*abs(y-.009));
    facade+=stone*(.21*exp(-440.*abs(y-.053))+.39*exp(-410.*abs(y+.01)));
    if palace && wing {facade+=stone*.21*exp(-364.*abs(y-.093));}
    let spire=(1.-smoothstep(.00045,.0015,x))*step(y,.235);
    let nx=clamp(sign(q.x)*(x-axis)/max(.005,shaft),-1.,1.);
    let pillar=stone*(.58+.29*nx+.33*sqrt(1.-nx*nx)+.09*sin(981.*y))+vec3f(.68,.53,.27)*balcony;
    let mask=max(max(wall,spire),select(minaret*tower,0.,palace));
    return mix(distant(sky,.93),vec4f(mix(mix(facade,pillar,select(minaret,0.,palace)),sky,.22),0.),mask);
}

/// Dalles en perspective, ombres portées des piliers et reflet atténué par la rugosité.
fn paving(p:vec2f,dist:f32,spacing:f32,stone:vec3f,exposure:f32)->vec4f {
    let width=footprint(dist)*max(1.,dist*.28);
    let grid=p*vec2f(.94,.73);
    let tile=abs(fract(grid)-.5);
    let joint=.5-max(tile.x,tile.y);
    let line=1.-smoothstep(.0008,.003+width,joint);
    let border=abs(abs(p.x)-1.51);
    let frame=1.-smoothstep(.005,.012+width,abs(border-.068));
    let slab=hash(grid);
    let base=masonry(p,stone,width)*(.84+.16*slab);
    let closest=vec2f(abs(p.x)-2.5,(fract(p.y/spacing+.5)-.5)*spacing);
    let shadow=exp(-3.9*max(0.,length(closest)-.21))*select(1.,0.,u.fx.z>=14.&&u.fx.z<=20.&&u.fx.z!=17.);
    let beam=smoothstep(.21,.88,abs(sin((p.y+.71*p.x)*3.14159/spacing)));
    let pattern=1.-(.38*line+.27*frame)*(1.-smoothstep(.012,.065,width));
    let floorColor=base*exposure*pattern*(.46+.44*beam)*(1.-.61*shadow);
    let fresnel=.44+.44*smoothstep(2.,11.,dist);
    let shine=exp(-9.*abs(abs(p.x)-1.81))*.14;
    return vec4f(floorColor+stone*shine,u.b.w*fresnel*(1.-.41*shadow)*(.86+.14*slab));
}

/// Verre ambré, armature ajourée et lueur de proximité des lampes.
fn luminaire(v:vec2f,width:f32,large:bool)->vec3f {
    let p=v*select(1.33,.79,large);
    let x=abs(p.x);
    let y=p.y;
    let shape=max(x+.68*max(0.,abs(y)-.097)-.096,abs(y)-.239);
    let halo=length(p*vec2f(1.,.81));
    if halo>1.8 && x>.14 {return vec3f(0.);}
    let window=1.-smoothstep(-width,width,shape);
    let metal=smoothstep(.004,.012+width,abs(x-.061))*smoothstep(.007,.013+width,abs(abs(y)-.114));
    let body=vec3f(1.,.59,.18)*(.095+metal*.85+.071*cos(y*87.));
    let chain=step(.229,y)*(1.-smoothstep(.002,.005+width,x));
    let glass=mix(body,vec3f(2.4,1.92,1.12),exp(-16.*halo))*smoothstep(.0,.018,-shape);
    let cap=step(.117,abs(y))*step(abs(y),.226)*(.22+.16*cos(x*190.));
    let light=.64*exp(-6.*halo)+.052*exp(-1.6*halo);
    return (glass+vec3f(cap))*window+vec3f(1.,.57,.18)*(light+.22*chain);
}

/// Voûtes profondes et fûts cylindriques. Les faces avant et arrière encadrent l'intrados.
fn arcade(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let gold=vec3f(1.,.699,.316);
    let tint=u.tint.rgb;
    let night=k==2||k==15||k==19||k==20||k==21;
    let court=k==14||k==16||k==19;
    let alley=k==15||k==18;
    let spacing=select(select(3.55,3.04,alley||k==20),4.4,court);
    let pixel=footprint(1.);
    let q=ray.xy/ray.z;
    let floorD=eye.y/max(-ray.y,.0001);
    let floorP=eye.xz+floorD*ray.xz;
    let courtScale=select(1.,.82,k==14);
    let roughness=noise(floorP*vec2f(2.6,9.3))-.5;
    let scatter=select(0.,.016*roughness,q.y<-.028*eye.y);
    let skyUV=vec2f(q.x+.013*eye.x,abs(q.y)+scatter)*courtScale;
    let sun=length(skyUV-select(vec2f(.21,.204),vec2f(-.22,.148),k==16));
    let haze=cloud(skyUV*4.2+u.fx.w);
    let skyDay=mix(select(vec3f(.43,.64,.85),vec3f(.93,.51,.28),k==16),vec3f(.98,.85,.67),.36*haze+.46*exp(-5.*skyUV.y));
    let skyNight=vec3f(.036,.065,.132)*(.76+.64*haze)+vec3f(.27,.44,.74)*exp(-9.*sun);
    let sky=select(skyDay,skyNight,night)+vec3f(1.,.89,.71)*(.28*exp(-6.*sun)+1.-smoothstep(.028,.031,sun));
    var stone=mix(vec3f(.62,.54,.42),tint,.31);
    if k==12 {stone=vec3f(.87,.86,.81)*(.83+.17*tint);}
    if k==2||k==17||k==10 {stone=tint*.62;}
    if k==14||k==19 {stone=mix(vec3f(.56,.59,.63),tint,.28);}
    let warm=mix(gold,tint,.39);
    let fog=select(mix(stone,skyDay,.29)*.81,vec3f(.031,.035,.057)+.07*tint,night);
    let ambient=select(.84,.32,night);
    var room=distant(fog*(.57+.32*haze)+tint*.16*exp(-3.*length(q)),.9);
    if court||alley {
        let side=select(-1.,1.,q.y>-.028*eye.y);
        let y=side*(q.y+.028*eye.y+scatter)*courtScale;
        room=skyline(vec2f(skyUV.x,y),sky,night);
    }
    var onFloor=ray.y<0.;
    if alley {
        let side=select(-2.51,2.51,ray.x>=0.);
        let dist=abs(side-eye.x)/max(.0001,abs(ray.x));
        let w=footprint(dist);
        let uv=eye.yz+ray.yz*dist;
        let y=abs(uv.x);
        let bay=uv.y/spacing+.5;
        let x=(fract(bay)-.5)*spacing;
        let seed=hash(vec2f(bay,side));
        let height=3.73+floor(seed*3.)*1.35;
        let merlon=.19*smoothstep(.15,.16,abs(fract(x*2.7)-.5));
        let wall=height+merlon-y;
        if uv.x>=0. {onFloor=false;}
        let door=length(vec2f(x,max(0.,y-1.42)))-.69;
        let window=max(abs(x)-.54,abs(y-3.31)-.69);
        let lines=abs(fract(vec2f(x,y)*vec2f(6.,4.))-.5);
        let screen=step(.12,min(lines.x,lines.y))*(.51+.43*ornament(vec2f(x,y)*4.));
        let trim=exp(-19.*abs(door-.12))+exp(-21.*abs(window-.086));
        let bands=exp(-13.*abs(y-2.52))+exp(-21.*abs(y-height+.19));
        let light=exp(-2.1*length(vec2f(x,y-2.29)));
        let plaster=masonry(uv,stone,w)*(.65+.4*seed)*(.74+.26*noise(uv*.74));
        var facade=plaster*(ambient+.74*light)*(1.-.52*bands)+.19*warm*trim;
        if door<0. {facade=vec3f(.092,.048,.024)*(.85+.12*cos(44.*x))+.18*warm*exp(8.*door);}
        if window<0. {facade=warm*(.06+screen*select(.17,.91,night));}
        facade*=.46+.54*smoothstep(.0,.48,y);
        room=mix(room,vec4f(facade,0.),smoothstep(-w,w,wall)*(1.-smoothstep(20.,50.,dist)));
    }
    var floorLayer=vec4f(0.);
    if onFloor {
        let surface=paving(floorP,floorD,spacing,stone,ambient);
        let visibility=1.-smoothstep(10.,32.,floorD);
        floorLayer=vec4f(surface.rgb,(1.-surface.w)*visibility);
    }
    let count=select(6,4,court);
    for(var i=count;i>=0;i--){
        let row=floor(eye.z/spacing)+1.+f32(i);
        let dz=row*spacing-eye.z;
        let d=dz/ray.z;
        let pt=eye.xy+q*dz;
        let reflected=pt.y<0.;
        // Le sol ne couvre que les objets situés derrière l'intersection du rayon.
        if onFloor && !reflected {
            room=mix(room,vec4f(floorLayer.rgb,0.),floorLayer.a);
            onFloor=false;
        }
        let y=abs(pt.y)+select(.0,scatter*min(4.,d),reflected);
        // Les travées s'ouvrent sur la place sans laisser transparaître la façade à travers la pierre.
        let opening=select(1.,1.+.037*max(.0,d-4.)*max(.0,d-4.),court);
        let local=select(fract(pt.x/5.+.5)*5.-2.5,pt.x/opening,court);
        let x=abs(local);
        let w=pixel*d+select(.0,.008+.0028*d,reflected);
        let fade=smoothstep(.21,1.14,d)*(1.-smoothstep(f32(count)-1.4,f32(count)+1.,dz/spacing));
        let depth=exp(-d*(.012+.072*u.b.y));
        if !alley && k!=20 {
            let spring=select(select(2.42,2.04,k==13),2.02,k==14||k==10);
            let h=y/opening-spring;
            let peak=select(.46,1.12,k==16||k==17||k==10);
            let archR=2.215;
            let r=length(vec2f(x+peak,max(.0,h)));
            var arc=r-archR-peak;
            let angle=atan2(h,x+peak);
            if k==12||k==13 {arc+=select(.018,.04,k==13)*sin(23.*angle)*smoothstep(.0,.36,h);}
            let side=select(-1.,1.,local>=0.);
            let slope=dot(vec2f(side*(x+peak),sign(pt.y)*max(.0,h))/r,q);
            let reveal=abs(slope)*.34;
            let thickness=arc+reveal;
            let radius=.257+.033*exp(-5.*y)+.118*smoothstep(-.37,-.048,h)+.104*(1.-smoothstep(.18,.37,y))
                +.031*exp(-51.*abs(h+.25))+.032*exp(-67.*abs(y-.26));
            let offset=local-side*2.5;
            let cosRay=inverseSqrt(1.+q.x*q.x);
            let nx=clamp(offset*cosRay/radius,-1.,1.);
            let nz=sqrt(max(0.,1.-nx*nx));
            let shaft=abs(offset)*cosRay-radius;
            let jamb=mix(-shaft,thickness,smoothstep(-.116,.018,h));
            var shape=jamb;
            if court {
                let top=select(4.21,5.16,k==14)*opening;
                shape=min(shape,top-y);
            }
            if k==21 {
                let fret=ornament(vec2f(local,y)*2.87);
                shape=max(shape,min(x-1.37,(fret-.34)*.046));
            }
            var cover=smoothstep(-w,w,shape)*fade;
            if court {cover*=1.-smoothstep(15.,18.,d);}
            if cover>0. {
                let cap=exp(-19.*abs(h+.09))+exp(-38.*abs(h+.34))+exp(-31.*abs(y-.21));
                let incised=exp(-86.*abs(h+.23))+exp(-90.*abs(y-.32));
                let lit=.29+.75*max(0.,.81*nx+.52*nz);
                let highlight=pow(max(0.,.54*nx+.842*nz),24.);
                let ao=(.52+.48*smoothstep(.0,.36,y))*(1.-.38*exp(-6.*abs(h+.34)));
                let normal=atan2(nx,nz+.0001);
                let detail=1.-smoothstep(8.,13.,d);
                var material=stone;
                if detail>0. && h<=0. {material=mix(stone,masonry(vec2f(normal*.37+row,y),stone,w),detail);}
                var color=material*ao*ambient*(lit+.043*cos(25.*normal));
                color+=warm*(.21*highlight+.071*pow(abs(nx),9.)+.36*cap*(lit+.55*highlight));
                color*=1.-.52*incised;
                if h>-.02 {
                    let trim=exp(-49.*abs(arc-.08))+exp(-61.*abs(arc-.25));
                    let frieze=ornament(vec2f(local,y)*select(3.81,2.4,k==10))*(1.-smoothstep(.008,.04,w));
                    var face=stone*ambient;
                    if detail>0. {face=mix(face,masonry(vec2f(local,y),stone,w)*ambient,detail);}
                    let light=.56+.21*side+.13*noise(pt*.92);
                    color=face*(light+.12*frieze);
                    if k==13 {
                        let block=fract(angle*11.4);
                        color=mix(color,select(vec3f(.49,.172,.074),vec3f(.83,.71,.52),block>.5),1.-smoothstep(.32,.35,arc));
                    }
                    if k==14||k==17||k==10 {color=mix(color,tint*(.16+.31*frieze),.54);}
                    if k==16 {color+=.26*warm*frieze;}
                    let trimColor=warm*(.45+.34*abs(cos(32.*angle)));
                    color+=trimColor*trim;
                    // L'intrados est moins éclairé que le parement, sans liseré lumineux continu.
                    color=mix(face*(.18+.21*abs(slope)),color,smoothstep(-w,w,arc-reveal));
                }
                if k==10 && h<0. {
                    let tile=ornament(vec2f(normal*.83,y)*2.6);
                    color+=tile*gold*.24*lit*(1.-smoothstep(.012,.036,w));
                }
                if k==2 {color+=tint*(.16*highlight+.074*lit);}
                if k==16 {color+=stone*.21*exp(-6.*abs(h+.22));}
                if k==21 {color*=vec3f(.59,.43,.28);}
                room=mix(room,vec4f(mix(fog,color,depth),0.),cover);
            }
        }
        if court || k==18 {continue;}
        let seed=hash(vec2f(row,sign(local)));
        let lampX=select(1.82,1.36+.38*seed,alley||k==20);
        let lampY=select(2.19,1.94+.72*seed,alley||k==20);
        let v=vec2f(x-lampX,y-lampY);
        if k!=20 && abs(v.x)>1.59 {continue;}
        var glow=luminaire(v,w,alley);
        if k==20 {
            let hoop=length(v*vec2f(1.,3.7));
            let crown=abs(hoop-.73);
            let crystal=length(vec2f(fract(v.x*13.)-.5,(v.y+.16+.16*cos(v.x*3.))*2.));
            let arm=abs(abs(v.x)*1.12+v.y-.83);
            let beads=length(vec2f(fract(atan2(v.y*3.7,v.x+.0001)*13.05)-.5,crown*4.));
            glow+=warm*(1.64*exp(-8.*beads)+.57*exp(-43.*crown)+.62*exp(-94.*arm)*step(.0,v.y));
            glow+=vec3f(1.,.86,.64)*step(abs(v.x),.732)*(.91*exp(-9.*crystal)+.14*exp(-3.*crystal));
        }
        room+=vec4f(fade*depth*glow*select(.23,.82,night),0.);
    }
    if onFloor {room=mix(room,vec4f(floorLayer.rgb,0.),floorLayer.a);}
    if !alley && !court {
        let beam=q.x+.54*q.y+.051*eye.x;
        let shafts=noise(vec2f(beam*12.,u.fx.w))*.73+noise(vec2f(beam*47.,u.fx.w))*.27;
        let glow=exp(-3.6*length(q-vec2f(.32,.33)));
        room+=vec4f(warm*shafts*glow*u.b.y*select(.66,.27,night),0.);
    }
    return room;
}


/// Les seize motifs sont prémultipliés avant réduction. Un demi-texel à chaque
/// niveau empêche le filtrage de ramener des branches de la case voisine.
fn specimen(index:i32,p:vec2f,pixel:f32)->vec4f {
    let lod=clamp(log2(max(1.,pixel*384.)),0.,3.);
    let pad=.51*exp2(ceil(lod))/384.;
    let uv=clamp(vec2f(p.x,1.-p.y),vec2f(pad),vec2f(1.-pad));
    let cell=vec2f(f32(index%4),f32(index/4));
    let texel=textureSampleLevel(nature,linear_filter,(cell+uv)*.25,lod);
    // Un retour anticipé avant l'échantillonnage fait disparaître des arbres sous DX12.
    return select(vec4f(0.),vec4f(min(texel.rgb,vec3f(texel.a)),texel.a),all(p>=vec2f(0.)) && all(p<=vec2f(1.)));
}

/// Un objet occulte le décor et la vidéo dans les mêmes proportions.
fn plantOver(bg:vec4f,sample:vec4f,light:vec3f,mist:vec3f,air:f32,opacity:f32)->vec4f {
    let c=mix(mist*sample.a,sample.rgb*light,air);
    return bg*(1.-sample.a*opacity)+vec4f(c*opacity,0.);
}

/// Éclairage du ciel et des crêtes éloignées, indépendant de la distance des plantes.
fn landscape(q:vec2f,k:i32)->vec4f {
    let night=k==31;
    let gold=k==26||k==27;
    let cold=k==28||k==25;
    let haze=select(vec3f(.91,.81,.65),vec3f(.71,.83,.94),cold);
    let zenith=select(vec3f(.15,.38,.59),vec3f(.29,.33,.51),gold);
    let sun=length(q-vec2f(-.238,.159));
    let clouds=cloud(q*vec2f(4.5,12.)+u.fx.w);
    var sky=mix(haze,zenith,smoothstep(-.032,.39,q.y));
    sky+=vec3f(.32,.23,.17)*smoothstep(.48,.82,clouds);
    if gold {
        sky=mix(sky,vec3f(1.,.51,.19),.41*exp(-3.*sun));
        sky+=vec3f(.47,.19,.04)*exp(-9.*abs(q.y-.09))*(.21+clouds);
    }
    if night {sky=galaxy(q)*.65+vec3f(.018,.064,.073)*exp(-6.*abs(q.y));}
    let glow=select(vec3f(1.,.72,.4),vec3f(.54,.91,1.),cold||night);
    let disk=1.-smoothstep(.022,.022+2.*footprint(1.),sun);
    sky+=glow*(.54*exp(-16.*sun)+.18*exp(-5.*sun))*select(1.,.48,night);
    sky+=vec3f(1.6,1.56,1.42)*disk;
    return distant(sky,.91);
}

/// Champ en profondeur. Le vent se propage dans le repère du sol. Les bases
/// des tiges sont fixes et seuls leurs sommets fléchissent.
fn meadow(eye:vec3f,ray:vec3f,garden:bool,bg:vec4f)->vec4f {
    let q=ray.xy/ray.z;
    let tint=u.tint.rgb;
    let sun=exp(-4.*abs(q.x+.238));
    let time=u.fx.y;
    let haze=select(vec3f(.93,.65,.31),vec3f(.018,.067,.082),garden);
    let horizon=q.y+.02*eye.y-.022;
    let hills=cloud(vec2f(q.x*4.+.076*eye.x,u.fx.w))+.054*noise(vec2f(q.x*184.,u.fx.w));
    let ridge=hills*.13-.035;
    let distantHill=select(mix(vec3f(.28,.217,.138),haze,.48+sun*.26),vec3f(.01,.064,.065),garden);
    let farHill=.054+noise(vec2f(q.x*8.+.032*eye.x,u.fx.w))*.06;
    var room=mix(bg,vec4f(mix(distantHill,haze,.58),0.),1.-smoothstep(farHill-.013,farHill+.003,horizon));
    room=mix(room,vec4f(distantHill,0.),1.-smoothstep(ridge-.008,ridge+.001,horizon));
    let earth=select(tint*(.26+.32*sun),vec3f(.009,.049,.039),garden);
    room=mix(room,vec4f(earth,0.),1.-smoothstep(-.065,.003,horizon));
    for(var i=8;i>=0;i--){
        let row=floor(eye.z/.79)+1.+f32(i);
        let z=row*.79;
        let d=(z-eye.z)/ray.z;
        let p=eye.xy+ray.xy*d;
        let seed=hash(vec2f(row,19.));
        let height=select(1.34,1.17,garden)*(.89+.22*seed);
        let h=p.y/height;
        let fade=smoothstep(.35,1.52,d)*(1.-smoothstep(4.8,7.11,z-eye.z));
        if h<0. || h>1. || fade==0. {continue;}
        let wind=.074*sin(2.46*p.x+z+1.27*time)+.037*sin(5.1*p.x+z*2.7+.86*time);
        let x=(p.x+wind*h*h)/height+4.*seed;
        let focus=footprint(d)/height+.009*exp(-1.39*d);
        let light=select((.53+1.23*sun)*(.79+.43*seed)*(.53+.72*h)*(.97+wind),.44+.43*h,garden);
        let warmth=select(mix(vec3f(1.),tint,.29),vec3f(.37,.84,.83),garden);
        for(var j=0;j<2;j++){
            let lane=x+.5*f32(j);
            let variation=hash(vec2f(lane+f32(j)*83.,row));
            let uv=vec2f(fract(lane),h*(1.14-.21*variation));
            let tile=select(8,6,garden)+select(0,1,variation>.43);
            let plant=specimen(tile,uv,focus);
            let air=exp(-d*(.023+.1*u.b.y));
            let edge=smoothstep(.0,.09,min(uv.x,1.-uv.x))*smoothstep(.0,.13,h)*(1.-smoothstep(.95,1.,h));
            room=plantOver(room,plant,warmth*light,haze,air,fade*edge);
        }
    }
    if garden {
        for(var i=0;i<5;i++){
            let z=(floor(eye.z/2.)+f32(i)+1.)*2.;
            let d=(z-eye.z)/ray.z;
            let grid=(eye.xy+ray.xy*d)*1.71+vec2f(.25*sin(.84*time+z),.19*cos(.67*time+z));
            let id=hash(grid+z);
            let at=fract(grid)-.23-.54*vec2f(id,hash(grid+31.));
            let radius=dot(at,at);
            let pulse=.63+.37*sin(time*1.9+id*57.);
            let light=exp(-radius*620.)+.24*exp(-radius*66.);
            let fade=smoothstep(.41,2.,d)*(1.-smoothstep(6.,10.,z-eye.z));
            room+=vec4f(tint*step(.74,id)*light*fade*pulse*1.65,0.);
        }
    }
    return room;
}

/// Arbres, sous-bois et lisière. L'indice absolu de la rangée fixe l'espèce,
/// la taille et la position, même lorsque la caméra franchit la rangée.
fn grove(eye:vec3f,ray:vec3f,k:i32,bg:vec4f)->vec4f {
    let tint=u.tint.rgb;
    let palm=k==29;
    let snow=k==28;
    let bamboo=k==24;
    let pink=k==23;
    let autumn=k==27;
    let q=ray.xy/ray.z;
    let time=u.fx.y;
    let warmth=select(vec3f(.82,.93,.91),vec3f(1.,.79,.58),pink||autumn);
    let mist=mix(warmth,tint,.32)*select(.78,.93,snow);
    let light=mix(vec3f(1.),tint,.48);
    let sun=length(q+vec2f(.238,-.118));
    let water=palm&&q.y<0.;
    var room=mix(bg,vec4f(mist*.68,0.),.72*exp(-5.*abs(q.y)));
    let distance=eye.y/max(-ray.y,.0001);
    let soil=eye.xz+distance*ray.xz;
    let ripple=noise(soil*vec2f(1.,16.)+.45*time)-.5;
    let shore=8.1+2.6*noise(soil*.39);
    let lake=water && distance<shore;
    if water {
        let sand=vec3f(.75,.55,.31)*(.93+.19*noise(soil*6.));
        room=mix(room,vec4f(sand,0.),1.-smoothstep(shore+2.,26.,distance));
        let base=vec3f(.012,.22,.26)+tint*(.12+.19*ripple+.22*exp(-1.3*abs(distance-shore)));
        room=mix(room,vec4f(base,0.),1.-smoothstep(shore-.66,shore+.01,distance));
    }
    if q.y<0. && !water {
        let n=cloud(soil*1.14);
        let path=1.-smoothstep(.3,1.62,abs(soil.x+.42*sin(soil.y*.54))+.41*n);
        let shafts=noise(vec2f(soil.x+.65*soil.y,soil.y*.46));
        let ground=mix(vec3f(.097,.136,.063),vec3f(.36,.257,.16),path);
        var base=mix(ground,tint,.12)*(n*.64+.7);
        if snow {base=vec3f(.77,.85,.96)*(.81+.22*n);}
        if pink||autumn {
            let petals=noise(soil*12.7);
            base+=tint*.34*smoothstep(.47,.814,petals)*(1.-smoothstep(.01,.17,footprint(distance)*distance));
        }
        let shadow=.51+.42*shafts+.23*smoothstep(.56,.74,n);
        room=mix(room,vec4f(base*shadow,0.),1.-smoothstep(6.,22.,distance));
    }
    for(var i=7;i>=0;i--){
        let layer=floor(eye.z/3.)+f32(i)+1.;
        let dz=3.*layer-eye.z;
        let d=dz/ray.z;
        let world=eye.xy+q*dz;
        let reflected=lake&&world.y<0.;
        let p=select(world,vec2f(world.x+.44*ripple,-world.y+.13*ripple),reflected);
        let reflectivity=select(1.,u.b.w*(.37+.24*ripple)*(1.-smoothstep(shore-.94,shore,distance)),reflected);
        let fade=smoothstep(1.48,3.8,d)*(1.-smoothstep(16.,24.,dz))*reflectivity;
        if p.y<0. || fade==0. {continue;}
        let air=exp(-d*(.023+.119*u.b.y));
        let spacing=select(4.29,3.76,bamboo||snow);
        let x=p.x/spacing+.131*(hash(vec2f(layer,19.))-.5);
        let drift=sin(.61*time+layer*7.7);
        for(var j=0;j<2;j++){
            let cell=floor(x+.5)+f32(j)-1.;
            let seed=hash(vec2f(cell,layer));
            let offset=spacing*(x-cell-.5-.17*(seed-.5));
            let tall=select(select(4.41,5.17,snow),6.1,bamboo);
            let height=tall*(.81+.47*seed);
            let y=p.y/height;
            let wide=select(1.13,.77,snow||bamboo);
            let lean=select(.16,.06,bamboo||snow)*(seed-.5);
            let spread=select(.14,.51,snow||palm||bamboo);
            let local=(offset-sign(cell+.5)*spread)/(height*wide)+y*(lean+.011*drift*y);
            let uv=vec2f(.5+select(local,-local,seed<.52),y);
            var tile=0;
            switch k {
                case 23: {tile=select(1,13,seed>.54);}
                case 24: {tile=3;}
                case 27: {tile=2;}
                case 28: {tile=4;}
                case 29: {tile=5;}
                default: {tile=select(0,12,seed>.66);}
            }
            let pixel=footprint(d)/height;
            let tree=specimen(tile,uv,pixel);
            let skyLight=.54+.66*smoothstep(.05,.81,y)+.41*exp(-4.*sun);
            let brightness=skyLight*(.71+.45*seed);
            let edge=smoothstep(.0,.019,y)*select(1.,1.-smoothstep(.72,1.,y),bamboo);
            let coverage=1.-smoothstep(.89,1.,abs(x-cell-.5));
            room=plantOver(room,tree,light*brightness,mist,air,fade*edge*coverage);
        }
        // Les graminées masquent le pied des arbres sans refermer le chemin de lecture.
        if p.y<1.35 && !snow {
            let cover=smoothstep(.62,2.1,abs(p.x+.37*sin(layer)))*smoothstep(.0,.15,p.y);
            let baseHeight=select(.18+.41*noise(vec2f(p.x*1.1,layer)),.79,palm);
            let uv=vec2f(fract(p.x/1.76+layer*.73),p.y/baseHeight);
            let low=specimen(select(6,15,palm),uv,footprint(d)/baseHeight);
            let shade=select(vec3f(.51,.62,.48),vec3f(.98,.54,.27),autumn);
            room=plantOver(room,low,shade,mist,air,fade*cover*(.18+.68*noise(vec2f(p.x*1.73,layer)))*smoothstep(.0,.12,min(uv.x,1.-uv.x)));
        }
        if !bamboo && !palm {
            let cell=p*1.81+vec2f(.31*sin(time*.78+layer),select(.53,.14,k==22)*time);
            let seed=hash(cell+layer*16.);
            let delta=fract(cell)-.25-.5*vec2f(seed,hash(cell+31.));
            let r=length(delta*select(vec2f(1.),vec2f(.79,1.45),pink||autumn));
            let radius=.021+.002*d;
            let mote=exp(-r*r/(radius*radius))+.13*exp(-17.*r);
            room+=vec4f(mix(tint,vec3f(1.),.25)*mote*fade*step(.85,seed),0.);
        }
    }
    if !lake {
        let x=q.x+.54*q.y+.049*eye.x;
        let shafts=.59*noise(vec2f(x*23.,u.fx.w))+.41*noise(vec2f(x*86.,u.fx.w));
        room+=vec4f(warmth*shafts*shafts*exp(-4.2*sun)*u.b.y*select(.83,.19,palm),0.);
    }
    return room;
}

/// Sommets éloignés, contreforts et parois rocheuses de la cascade.
fn valley(eye:vec3f,ray:vec3f,falls:bool,bg:vec4f)->vec4f {
    let q=ray.xy/ray.z;
    let tint=u.tint.rgb;
    let time=u.fx.y;
    let mist=mix(vec3f(.64,.74,.87),tint,.29);
    var room=bg;
    // Les crêtes dépassent le cadre en bas. Le voile atmosphérique sépare
    // les reliefs sans révéler la limite de leurs textures.
    for(var i=3;i>=0;i--){
        let f=f32(i);
        let x=q.x+eye.x/(6.+5.7*f)+.018*sin(eye.z/(6.+5.*f));
        let y=q.y+(eye.y-1.46)/(6.+5.7*f);
        let ridge=select(.13*sqrt(x*x+.032),.0,i==3);
        let coord=.5+x*select(.52,-.43,i%2==0)+.086*sin(f*3.62);
        let height=select(.87,.64,i<2);
        let v=(y-ridge+.38-.12*f)/height+.56;
        let peak=specimen(select(11,10,i>=2),vec2f(1.-abs(fract(coord*.5)*2.-1.),max(.025,v)),footprint(1.)/height);
        let air=exp(-f*(.091+.18*u.b.y));
        let shade=mix(vec3f(.097,.21,.23),vec3f(.86,.91,.98),f*.333);
        room=plantOver(room,peak,shade*mix(vec3f(1.),tint,.29),mist,air,1.);
    }
    if !falls {
        let v=q+vec2f(.049*eye.x,.073*(eye.y-1.46));
        let valleyFloor=exp(-7.*abs(v.y+.21));
        room+=vec4f(mist*.42*valleyFloor*u.b.y,0.);
        for(var i=0;i<3;i++){
            let f=f32(i);
            let coord=v.x*(13.-f*2.7)+eye.x*f*.94+f*1.7;
            let h=v.y+.36+.061*f-.46*sqrt(v.x*v.x+.016);
            let height=.11+.077*f;
            let seed=hash(vec2f(coord,f));
            let pine=specimen(12,vec2f(.5+(fract(coord)-.5)*.81,h/height+seed*.42),footprint(1.)/height);
            let ground=1.-smoothstep(.0,.053,h);
            let brush=noise(vec2f(coord*5.,h*24.));
            room=mix(room,vec4f(tint*(.065+.087*brush+.045*exp(-7.*abs(h))),0.),ground);
            room=plantOver(room,pine,vec3f(.25,.37,.45),mist,.83+.069*f,1.);
        }
        return room;
    }
    let pos=q+vec2f(.086*eye.x,(eye.y-1.46)*.086);
    let stream=vec2f(pos.x*1.91+.49,pos.y*1.74+.54);
    let flow=cloud(vec2f(stream.x*54.,stream.y*6.+time*2.7));
    let water=specimen(14,stream+vec2f(.013*flow,.015*flow),footprint(1.)*1.72);
    room=plantOver(room,water,mix(tint,vec3f(1.),.65)*(.67+.62*flow),mist,.95,1.);
    let side=abs(pos.x)+.051*cloud(pos*10.);
    let wall=specimen(11,vec2f(clamp(side*.81+.21,.03,.976),max(.018,.34+pos.y*.91)),footprint(1.));
    let moss=smoothstep(.5,.71,cloud(pos*19.));
    room=plantOver(room,wall,mix(vec3f(.46,.51,.5),vec3f(.32,.68,.26),moss),mist,.93,smoothstep(.13,.21,side));
    let foam=cloud(pos*vec2f(11.,6.)+vec2f(0.,-.63*time));
    let spray=exp(-5.*length((pos+vec2f(0.,.31))*vec2f(1.,1.76)));
    let pool=noise(vec2f((pos.x+.072*eye.x)*13.,pos.y*241.+time*1.82));
    room=mix(room,vec4f(tint*(.18+.34*pool),0.),1.-smoothstep(-.28,-.24,pos.y+.012*pool));
    room=mix(room,vec4f(mix(tint,vec3f(1.),.5),0.),spray*(.24+.69*foam));
    let bank=specimen(15,vec2f(fract((pos.x+.056*eye.x)*1.76),pos.y*2.1+1.05),footprint(1.)*1.76);
    room=plantOver(room,bank,vec3f(.63,.77,.71),mist,.97,smoothstep(.18,.37,abs(pos.x))*smoothstep(-.5,-.35,pos.y+.034*pool));
    return room;
}

/// Projection du paysage avant la végétation de premier plan.
fn plantBackground(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    return landscape(ray.xy/ray.z+.012*eye.xy,k);
}


/// Reflet dans le plan d'eau avec rides ancrées au sol.
fn reflectedSky(eye:vec3f,ray:vec3f)->vec2f {
    let v=ray.xy/ray.z;
    if v.y>=0. {return v;}
    let p=eye.xz+ray.xz*eye.y/max(.0001,-ray.y);
    let wave=noise(p*vec2f(3.,21.)+vec2f(0.,u.fx.y*.75))-.5;
    return vec2f(v.x+wave*v.y*.21,-v.y*(1.+wave*.18));
}

/// Deux tailles d'étoiles. La largeur minimale suit le pixel pour éviter
/// le scintillement des points fins lors d'un mouvement de caméra.
fn starlight(p:vec2f,scale:f32,density:f32)->vec3f {
    let grid=p*scale;
    let seed=hash(grid);
    let at=fract(grid)-.18-.64*vec2f(hash(grid+71.),hash(grid-53.));
    let r2=dot(at,at);
    let size=.025+.035*hash(grid+11.);
    let width=max(size,footprint(1.)*scale*.6);
    let core=exp(-r2/(width*width))*size/width;
    let flare=.17*exp(-r2*65.)+.048*exp(-r2*16.);
    let color=mix(vec3f(.56,.75,1.),vec3f(1.,.79,.54),smoothstep(.38,.84,hash(grid-7.)));
    return color*step(1.-density,seed)*(core*1.6+flare)*(.6+.4*sin(73.*seed+u.fx.y*.67));
}

/// Gaz diffus et poussières opaques à des distances différentes du regard.
fn starCloud(p:vec2f,eye:vec3f,k:i32)->vec3f {
    let tint=u.tint.rgb;
    let drift=vec2f(eye.x+.17*sin(eye.z*.31),eye.y-1.46);
    let q=p+.029*drift;
    let warp=cloud(q*4.6+u.fx.w);
    let fine=cloud(q*43.+warp*3.+.24*drift);
    let density=cloud(q*9.1+vec2f(warp*2.7,fine*.54)+.13*drift);
    let dust=smoothstep(.35,.68,density+.24*(fine-.5));
    let grain=cloud(q*155.+.71*drift);
    if k==4 {
        let v=q-vec2f(.233,.108);
        let disk=vec2f(v.x+.44*v.y,(v.y-.44*v.x)*2.34);
        let r=length(disk);
        let angle=2.*atan2(disk.y,disk.x+.00001)+5.*log(.033+r);
        let arms=.5+.5*cos(angle+3.1*warp+1.6*fine);
        let spiral=exp(-4.8*r)*(.27+arms*arms)*(.24+1.4*dust+grain);
        return mix(tint,vec3f(.55,.32,.94),fine)*spiral+vec3f(1.,.86,.69)*(1.53*exp(-37.*r)+.32*exp(-12.*r));
    }
    let lane=q.y-.46*q.x+.15*(warp-.5);
    if k==35 {
        let band=exp(-7.8*abs(lane));
        let core=exp(-3.9*length(q-vec2f(-.17,-.073)));
        let split=smoothstep(.0,.046,abs(lane+.062*(density-.5)+.026*(fine-.5)));
        let stars=starlight(p,207.,.47)*.81+vec3f(grain*grain);
        let light=mix(tint,vec3f(1.,.65,.4),core);
        return band*(.15*tint+(stars+light*(.34+core))*mix(.18,1.,split)*(.46+dust)*(.19+fine));
    }
    let fold=density+.43*warp+.13*fine-.78;
    let rim=exp(-20.*abs(fold))*(.21+fine*grain*1.84);
    let gas=mix(vec3f(.084,.28,.59),tint,smoothstep(.22,.78,warp));
    let glow=exp(-4.6*abs(q.y+.47*q.x-.13));
    return (.26+glow)*(gas*(.17+dust*.49+rim)+vec3f(1.,.46,.32)*rim*glow)*smoothstep(-.18,.0,fold);
}

/// Bancs de nuages éclairés à contre-jour. Le décalage entre les plans
/// suit la caméra, le vent et les ombres restent continus pendant une recherche.
fn cloudscape(eye:vec3f,q:vec2f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let storm=k==39;
    let sunset=k==38;
    let sun=q-vec2f(.215,.112)+.012*eye.xy;
    let radius=length(sun);
    let warm=select(tint,mix(tint,vec3f(1.,.51,.18),.45),sunset);
    let high=select(vec3f(.046,.22,.46),vec3f(.17,.095,.33),sunset);
    let haze=exp(-5.*abs(q.y-.006));
    let horizon=select(vec3f(.93,.88,.86),warm*1.25,sunset);
    var sky=mix(high,horizon,haze);
    let radiance=exp(-7.*radius);
    let disk=1.-smoothstep(.032,.032+2.*footprint(1.),radius);
    sky+=warm*(.22*haze+.73*radiance)+vec3f(1.,.9,.68)*(disk+2.36*exp(-24.*radius));
    if storm {sky=tint*(.16+.68*haze);}
    let t=u.fx.y;
    let cirrus=cloud(q*vec2f(4.,24.)+vec2f(.024*t,u.fx.w));
    sky+=tint*smoothstep(.43,.88,cirrus)*.36;
    var room=distant(sky,.92-.64*max(disk,radiance));
    for(var i=3;i>=0;i--){
        let f=f32(i);
        let depth=4.+f*5.;
        let parallax=vec2f(eye.x,eye.y-1.46)/(depth+1.);
        let at=(q+parallax)*(1.+.093*sin(eye.z/depth));
        let p=at*vec2f(2.6+f,4.2+f)+vec2f(.027*t+7.13*f,16.3*f);
        let n=cloud(p);
        let detail=cloud(p*4.3+vec2f(n*1.7,t*.017));
        let cotton=n+.24*detail+.023*noise(p*29.);
        var height=q.y+.223-.054*f+u.b.x*.13;
        if storm {height=-q.y+.13-.092*f;}
        if sunset&&i==1 {height=.224-q.y;}
        let cover=.37*(cotton-.555)-height;
        let edge=smoothstep(-.057,.029,cover);
        let silver=exp(-24.*abs(cover))*(.45+.7*detail);
        let scattered=smoothstep(.24,.74,n)*(.32+.68*detail);
        let shadow=select(vec3f(.085,.15,.29),vec3f(.15,.077,.16),sunset);
        var bank=mix(shadow,horizon,.064*f+scattered*.42)+warm*silver*(.46+2.27*radiance);
        bank+=warm*radiance*(.36+scattered)*exp(-6.*abs(cover));
        if storm {
            let flash=pow(max(0.,cos(.83*t+1.1)),24.);
            let back=exp(-6.*length(sun+vec2f(.47,.042)));
            bank=tint*(.033+.042*f+.46*scattered+.38*silver+back*(.75+flash)*detail);
        }
        room=mix(room,vec4f(bank,0.),edge);
    }
    return room;
}

/// Voiles polaires repliés et reflet de la lune sur les petites vagues.
fn polarSky(eye:vec3f,ray:vec3f,ocean:bool)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let water=ocean&&ray.y<0.;
    var p=ray.xy/ray.z;
    if ocean {p=reflectedSky(eye,ray);}
    let moon=p-vec2f(.21,.158)+eye.xy*.012;
    let n=cloud(p*6.+u.fx.w);
    var c=vec3f(.01,.017,.066)+tint*.19*exp(-7.*abs(p.y))+.6*starlight(p,92.,.061);
    for(var i=0;i<3;i++){
        let f=f32(i);
        let x=p.x+.025*eye.x*(f+1.)+.017*sin(eye.z*.31)+.013*t+.68*f+p.y*(.24-.48*p.x);
        let bend=sin(5.*x+.25*t)+.36*sin(13.*x-.18*t);
        let fold=x+.095*bend+.021*noise(vec2f(16.*x,t*.13));
        let y=p.y-.072-.045*f-.076*bend-.022*sin(31.*fold+f);
        let threads=noise(vec2f(fold*118.,f+t*.17));
        let ribbon=smoothstep(-.025,.023,y)*exp(-10.*abs(y))*(.16+threads*.55+n*.24);
        let shade=mix(tint,vec3f(.61,.19,.94),smoothstep(.014,.158,y));
        c+=select(1.,.34,ocean)*(shade*ribbon*(.32+.79*noise(vec2f(15.*fold,f)))+.082*tint*exp(-53.*abs(y)));
    }
    if !ocean {
        let x=p.x+.053*eye.x;
        let hill=cloud(vec2f(x*3.7,13.))+.046*noise(vec2f(x*112.,3.));
        let ridge=p.y+.247-.202*hill;
        let rock=cloud(vec2f(x*37.+p.y*31.,p.y*18.));
        let snow=vec3f(.36,.51,.63)*smoothstep(.35,.68,rock)*exp(-26.*abs(ridge));
        let fog=exp(-19.*abs(p.y+.153));
        c=mix(vec3f(.01,.022,.053)+snow,c,smoothstep(-.002,.003,ridge))+tint*.13*fog;
        let shore=p.y+.317-.16*cloud(vec2f(p.x*4.+.72*eye.x,7.));
        c*=.14+.86*smoothstep(-.006,.003,shore);
    } else {
        let belt=p.y+.28*p.x-.21+.12*(n-.5);
        let dust=cloud(p*29.+n+.12*eye.xz);
        c+=mix(tint,vec3f(.94,.49,.79),n)*exp(-11.*abs(belt))*(.12+1.12*dust*dust);
        c+=vec3f(.41,.21,.33)*exp(-17.*p.y);
        let r=length(moon);
        let disk=1.-smoothstep(.042,.042+footprint(1.)*2.,r);
        c+=vec3f(.83,.94,1.)*(disk*(1.15-.84*cloud(moon*67.))+.49*exp(-12.*r));
        if water {
            let ripples=noise(vec2f(p.x*41.,p.y*348.+t*1.72));
            let path=exp(-abs(moon.x)*22.)*smoothstep(.51,.91,ripples);
            return vec4f(vec3f(.006,.028,.058)+u.b.w*(c*(.19+.69*ripples)+tint*path*1.24),0.);
        }
    }
    return distant(c+tint*u.b.y*n*.091,.91);
}

/// Éclipse totale, couronne effilée et dernier éclat à la limite du disque.
fn eclipse(p:vec2f,sky:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let v=p-vec2f(.012,.091);
    let r=length(v);
    let dir=v/max(r,.0001);
    let edge=r-.159;
    let t=u.fx.y;
    let corona=cloud(dir*5.2+t*.044);
    let hair=noise(dir*96.+r*7.+t*.13);
    let rays=exp(-abs(edge)*(12.+34.*corona))*(.15+1.6*corona*corona)*(.73+.52*hair);
    let aureole=exp(-106.*abs(edge))*(.91+.53*noise(dir*33.+t*.09));
    let bead=length(v-vec2f(.119,.105));
    let pearl=exp(-49.*bead)*2.1+.36*exp(-9.*bead);
    let light=tint*(rays+aureole)+vec3f(1.,.92,.76)*(pearl+exp(-310.*abs(edge)));
    let mask=smoothstep(-footprint(1.),footprint(1.),edge);
    return mix(vec4f(.005,.007,.015,0.),distant(sky*.5+light,.92),mask);
}

/// La face éclairée et l'ombre sur les anneaux utilisent la même direction.
fn planet(p:vec2f,eye:vec3f,sky:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let v=p-vec2f(.164,.106)+eye.xy*.018;
    let body=mat2x2f(.956,-.294,.294,.956)*v/(.139+.006*sin(eye.z*.34));
    let r=length(body);
    let px=footprint(1.)/.139;
    let normal=vec3f(body,sqrt(max(.0,1.-r*r)));
    let sun=normalize(vec3f(-.8,.57,.39));
    let diffuse=smoothstep(-.19,1.,dot(normal,sun));
    let latitude=body.y-.22*normal.z;
    let n=cloud(vec2f(body.x*2.+u.fx.y*.063,latitude*12.));
    let stripe=noise(vec2f(latitude*41.+.62*n,12.));
    let bands=mix(tint*.55,vec3f(1.,.9,.76),.69*n+.31*stripe);
    let shade=bands*(.062+1.27*diffuse)+tint*.38*exp(-18.*abs(1.-r))*diffuse;
    let orbit=vec3f(body,-body.y*3.4);
    let radius=length(orbit);
    let width=px*mix(1.,3.55,abs(orbit.z)/max(radius,.001));
    let rings=smoothstep(1.24,1.24+width,radius)*(1.-smoothstep(2.15-width,2.15,radius));
    let gap=smoothstep(.0,.043+width,abs(radius-1.837));
    let grain=mix(noise(vec2f(radius*52.,1.)),.5,smoothstep(.011,.051,width));
    let depth=clamp(.54+.29*grain+.21*sin(radius*16.),0.,1.);
    let shadow=length(orbit-sun*min(0.,dot(orbit,sun)));
    let ringLight=.12+.92*smoothstep(.88,1.06,shadow);
    let mask=1.-smoothstep(1.-px,1.+px,r);
    let lit=mix(tint,vec3f(1.,.91,.79),.55)*ringLight*depth;
    let alpha=rings*gap*select(1.-mask,1.,orbit.z>0.);
    let background=distant(sky+tint*.16*exp(-5.*abs(r-1.)),.93);
    return mix(mix(background,vec4f(shade,0.),mask),vec4f(lit,0.),alpha);
}

/// Traînées indépendantes dont la tête et la queue s'éteignent avant le cycle suivant.
fn meteors(p:vec2f,eye:vec3f)->vec3f {
    let tint=u.tint.rgb;
    var c=tint*.16*exp(-5.*abs(p.y-.38*p.x))*cloud(p*8.);
    for(var i=0;i<8;i++){
        let f=f32(i);
        let cycle=u.fx.y*(.24+.023*f)+hash(vec2f(f,22.));
        let seed=hash(vec2f(f,cycle));
        let phase=fract(cycle);
        let dir=normalize(vec2f(1.,.41+.36*seed));
        let pos=vec2f((seed-.5)*1.32,.49*hash(vec2f(f+17.,cycle))-.111);
        let v=p-pos+dir*(phase-.27)*.88+eye.xy*.004*f;
        let x=dot(v,dir);
        let y=abs(dot(v,vec2f(-dir.y,dir.x)));
        let head=exp(-length(v)*136.);
        let width=.0011+footprint(1.)*.39;
        let trail=smoothstep(-width,.002,x)*exp(-abs(x)*13.)*(exp(-y/width)+.18*exp(-y*142.));
        let life=smoothstep(.0,.14,phase)*(1.-smoothstep(.52,.78,phase));
        c+=life*(vec3f(1.,.93,.84)*head+tint*trail)*(.82+1.22*seed);
    }
    let belt=p.y+.216;
    let mist=cloud(vec2f(p.x*4.+.31*eye.x,9.));
    return c+tint*(.27+.29*mist)*exp(-14.*abs(belt))+.13*vec3f(.92,.33,.31)*exp(-21.*abs(belt));
}

/// Déplacement des objets célestes avec la caméra de lecture.
fn skyPoint(eye:vec3f,ray:vec3f)->vec2f {
    return ray.xy/ray.z*(1.-.033*sin(.23*eye.z))+.012*eye.xy;
}

/// Ciel lointain et étoiles communs aux nébuleuses et aux orbites.
fn starField(eye:vec3f,ray:vec3f,p:vec2f,k:i32)->vec3f {
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let veil=cloud(q*4.5+.09*eye.xz);
    if k==3 {
        let halo=exp(-4.6*length(p-vec2f(.09,.26)));
        let dust=tint*halo*(.02+.26*veil*veil)*(.75+u.b.y);
        return vec3f(.003,.005,.014)+dust+.32*starlight(p,44.,.042);
    }
    let stars=starlight(p,109.,.092)+starlight(q+.036*eye.xy,34.,.058);
    return vec3f(.007,.012,.042)+stars+tint*u.b.y*veil*.094;
}

/// Passage des astres devant les étoiles du fond.
fn cosmos(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let p=skyPoint(eye,ray);
    var c=starField(eye,ray,p,k);
    switch k {
        case 34: {return eclipse(p,c);}
        case 36: {
            c+=meteors(p,eye);
            let ridge=p.y+.336-.195*cloud(vec2f(p.x*6.+.57*eye.x,4.));
            c*=.067+.933*smoothstep(-.003,.003,ridge);
        }
        case 37: {return planet(p,eye,c);}
        default: {}
    }
    return distant(c,.93);
}


/// Étoffes, métal, marbre et encres. Les ondulations se déplacent plus
/// lentement que les fils et les reflets proches de l'objectif.
fn material(eye:vec3f,q:vec2f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y*.21;
    let v=q+.065*eye.xz;
    let n=cloud(v*3.1+u.fx.w);
    let wind=sin(v.x*4.4+t)+.43*sin(8.*v.x-3.*v.y+t);
    let strand=v.y+.087*wind-.22*v.x+.096*n;
    let phase=19.*strand+1.41*sin(v.x*4.-v.y*2.4+t);
    let sheen=.5+.5*cos(phase);
    var c=vec3f(0.);
    if k==44 {
        let weave=sin(446.*strand)*(1.-smoothstep(.001,.006,footprint(1.)));
        let silk=.091+.26*sheen+.38*pow(sheen,4.)+.42*pow(sheen,21.);
        let thread=sin(54.*strand+3.*n+t+2.*sin(4.6*v.x));
        c=mix(tint,vec3f(.37,.15,.55),.35+.32*sin(phase+.81))*silk*(1.+.068*weave+.17*thread);
        c+=tint*.14*exp(-4.*abs(strand-.15));
    } else if k==46 {
        let curve=exp(-16.*abs(strand-.31));
        let pearl=.61+.17*sheen+.13*curve+.14*exp(-3.*abs(v.x+.18));
        let shade=1.-.33*exp(-4.*length(q*vec2f(1.,1.4)+vec2f(0.,.19)));
        c=tint*pearl*shade+vec3f(.069,.041,.016)*(.5+.5*sin(phase));
    } else if k==49 {
        let drape=v.x+.024*wind+.047*n+.038*sin(4.*v.x+t)*v.y;
        let ridge=.5+.5*sin(57.*drape+1.63*sin(19.*drape));
        let fibers=noise(vec2f(drape*226.,.5*t));
        let beam=(.14+.66*pow(ridge,6.)+.26*ridge+.19*fibers)*(.44+.68*fibers);
        let base=mix(vec3f(.24,.074,.21),tint,smoothstep(-.42,.24,q.y+.12*ridge));
        c=base*beam*(.62+.51*smoothstep(-.27,.21,q.y))+.21*tint*exp(-6.*abs(q.y-.29));
    } else if k==45 {
        let v0=vec2f(v.x+.24*sin(5.*v.y+t),v.y+.16*sin(4.*v.x-t));
        let swirl=cloud(v0*2.34+.42*n+t*.19);
        let wave=sin(v0.y*14.+10.*swirl+2.7*n);
        let light=.5+.5*sin(5.1*wave+5.*swirl);
        c=tint*(.117+.51*light*light+.16*swirl)+vec3f(1.,.82,.48)*(.42*pow(light,14.)+.36*exp(-19.*abs(wave+.24)));
    } else if k==47 {
        let grain=cloud(v*vec2f(7.,13.)+n*2.);
        let branch=cloud(v*42.+grain*3.);
        let stone=cloud(v*3.6+vec2f(n*1.52,grain*.38))+.12*grain+.039*branch;
        let seam=abs(stone-.59);
        let width=.004+footprint(1.)*.87;
        let line=exp(-seam/width)*.77+.17*exp(-49.*seam);
        let polish=.13*exp(-12.*abs(v.y+.52*v.x-.27));
        c=vec3f(.026,.034,.058)*(.86+grain)+vec3f(polish)+tint*(line*(.44+.69*branch)+.14*exp(-116.*abs(grain-.38)));
    } else {
        let drift=vec2f(.21*sin(v.y*5.+t),t*.094);
        let dye=cloud(v*3.4+drift+1.67*n);
        let plume=cloud(v*8.6+vec2f(3.12*dye,n*2.6)+drift);
        let wisp=cloud(v*36.+plume*2.41);
        let fluid=dye*.62+plume*.3+wisp*.08;
        let ink=mix(vec3f(.014,.018,.091),tint,smoothstep(.42,.69,fluid));
        let milk=mix(tint,vec3f(.68,.81,.89),.74);
        c=mix(milk*(.71+.28*n),ink,smoothstep(.31,.54,fluid));
        c+=tint*.39*exp(-53.*abs(fluid-.51));
    }
    return distant(c*(.84+.32*u.b.y),.69);
}

/// Plans lumineux ordonnés du fond vers la caméra. Le fondu est nul
/// à chaque extrémité de la rangée pour éviter les sauts lors du défilement.
fn abstractScene(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y*.21;
    let q=ray.xy/ray.z;
    if k==44||k==45||k==46||k==47||k==49||k==51 {return material(eye,q,k);}
    let v=q+.031*eye.xz;
    let n=cloud(v*4.+u.fx.w);
    let halo=exp(-4.3*length(v-vec2f(-.22,.24)));
    let mist=.14*n*n+.33*halo;
    var c=tint*(.027+mist)+vec3f(.009,.013,.039);
    if k==41 {
        let arc=abs(v.y-.21*sin(4.*v.x+t)-.12*n+.055);
        c=tint*(.013+.18*mist+.47*exp(-12.*arc)*n);
    }
    if k==52 {
        c=mix(tint,vec3f(.31,.28,.81),smoothstep(-.31,.25,q.y))*(.29+.48*n+.29*halo);
        c+=vec3f(.31,.15,.046)*exp(-9.*abs(q.y+.13));
    }
    if k==42 {c+=tint*.34*exp(-8.*length(q));}
    var through=.91;
    for(var i=8;i>=0;i--){
        let layer=floor(eye.z/1.94)+f32(i)+1.;
        let dz=layer*1.94-eye.z;
        let d=dz/ray.z;
        let p=eye.xy+ray.xy*d-vec2f(0.,1.46);
        let seed=hash(vec2f(layer,22.));
        let fade=smoothstep(.43,2.14,d)*(1.-smoothstep(10.,17.46,dz));
        let angle=seed*6.28+.17*t;
        let m=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
        var a=m*p;
        let px=footprint(d);
        let depth=fade*exp(-d*(.023+.083*u.b.y));
        let light=mix(tint,vec3f(.99,.88,.79),.54*seed);
        if k==41||k==52 {
            let cells=a*select(2.51,.64,k==52)+vec2f(.19*sin(t+layer),t*.72);
            let at=fract(cells)-.36-.28*vec2f(hash(cells),hash(cells+37.));
            let radius=length(at);
            let s=hash(cells+layer*18.);
            let size=select(.017+.037*s*s+.32*px,.059+.18*s,k==52);
            let blur=exp(-radius*radius/(size*size));
            let ring=exp(-39.*abs(radius-size));
            let glow=select(blur+.21*exp(-13.*radius),.34*blur+.22*ring,k==52);
            let pulse=.69+.31*sin(s*78.+t*4.);
            c+=step(.71,s)*depth*light*glow*pulse*select(1.61,.71,k==52);
        } else if k==43 {
            let grid=a*.42+seed;
            let id=hash(grid);
            let tile=fract(grid)-.5;
            let bevel=abs(tile)-vec2f(.29,.187+.082*id);
            let edge=length(max(bevel,vec2f(0.)))+min(max(bevel.x,bevel.y),0.)-.043;
            let glass=depth*step(.65,id);
            let coverage=glass*(1.-smoothstep(-px,px,edge));
            let shine=exp(-12.*abs(tile.y+.61*tile.x+.17*sin(t+layer)));
            let rim=exp(-abs(edge)/(.005+.37*px));
            let facet=mix(tint,vec3f(.56,.36,.95),smoothstep(-.3,.24,tile.y));
            c=mix(c,facet*(.143+.58*shine),coverage*.67);
            c+=glass*rim*light*(.48+1.32*shine);
            through*=1.-coverage*.39;
        } else if k==48 {
            let u0=a*.31;
            let v0=abs(fract(u0)-.5);
            let r=length(v0);
            let shape=min(max(v0.x,v0.y),.707*(v0.x+v0.y));
            let edge=min(abs(shape-.302),abs(r-.094));
            let ink=exp(-edge/(.005+.23*px))+.16*exp(-28.*edge);
            let gold=vec3f(1.,.69,.28)*exp(-88.*abs(shape-.21));
            let weight=depth*smoothstep(.73,1.9,length(p))*(1.-smoothstep(8.,16.,d));
            c=mix(c,tint*(.041+.26*ornament(u0))+light*ink+gold,weight);
            through*=1.-weight*.49;
        } else {
            if k==50 {a+=vec2f(1.35*seed+.81,.0);a.y*=1.+.89*seed;}
            let radius=length(a);
            let ring=radius-select(2.07,.59+.89*seed,k==50);
            let phi=atan2(a.y,a.x+.00001);
            let gleam=pow(abs(cos(phi*2.+t+layer)),8.);
            let rim=exp(-abs(ring)/(.017+.81*px));
            var glow=rim+.24*exp(-6.*abs(ring));
            if k==42 {
                let spokes=pow(abs(cos(12.*phi)),15.);
                glow+=.38*exp(-49.*abs(ring-.19))+spokes*.44*exp(-3.*abs(ring));
            } else {
                glow+=.34*exp(-43.*abs(ring-.079));
            }
            c+=depth*glow*(light*(.49+.67*gleam)+tint*.18);
        }
    }
    return distant(c,through);
}

/// Rayons réfractés au plafond de l'eau et bulles à plusieurs profondeurs.
fn underwater(eye:vec3f,ray:vec3f)->vec4f {
    let q=ray.xy/ray.z;
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let x=(q.x+.19)/(1.31-clamp(q.y,-1.,.92))+.041*eye.x;
    let shafts=cloud(vec2f(11.*x,t*.13+eye.z*.24));
    let beam=noise(vec2f(x*91.,t*.38))*.21+shafts;
    let light=exp(-2.2*length(q-vec2f(-.19,.4)));
    let surface=vec2f(q.x*6.,q.y*26.)+eye.xz*.32;
    let wave=cloud(surface+vec2f(t*.25,.3*sin(t*.4)));
    let ripple=abs(cloud(surface*1.8+wave*1.7-t*.19)-.5);
    let shine=smoothstep(.103,.33,q.y+.12*(wave-.5))*(.36+wave+.69*exp(-27.*ripple));
    var c=vec3f(.002,.029,.084)+tint*(.06+light*(.33+beam*beam+shine));
    for(var i=1;i<=3;i++){
        let f=f32(i);
        let grid=q*(5.+6.*f)+eye.xy*.61+vec2f(.16*sin(t+f),-t*(.33+.14*f));
        let p=fract(grid)-.23-.54*vec2f(hash(grid+19.),hash(grid-8.));
        let seed=hash(grid);
        let r=length(p);
        let bubble=exp(-86.*abs(r-.042-.039*seed))*(.36+.29*sign(p.y));
        c+=tint*bubble*step(.93,seed)*(.76-.16*f);
    }
    return distant(c,.64+.24*clamp(q.y,-1.,1.));
}

/// Reflets diffus de la ville à travers les perles et les filets de pluie.
fn rainyPane(p:vec2f)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    var c=vec3f(.012,.029,.08)+tint*.21*exp(-5.*abs(p.y-.05));
    var drops=0.;
    for(var i=1;i<=3;i++){
        let f=f32(i);
        let lights=p*vec2f(4.5,3.8)*f+.31*noise(p*6.)+f;
        let b=fract(lights)-.32-.36*vec2f(hash(lights-17.),hash(lights+19.));
        let color=mix(tint,vec3f(1.,.46,.17),hash(lights));
        let blur=1.-smoothstep(.085,.315,length(b));
        c+=color*blur*hash(lights+74.)*.89*exp(-5.*abs(p.y+.105));
        let x=p.x*f*16.+f;
        let speed=hash(vec2f(x,f));
        let grid=vec2f(x,p.y*8.*f+speed*37.+t*(.025+.56*speed*speed));
        let v=fract(grid)-.25-.5*vec2f(hash(grid+8.),hash(grid-7.));
        let at=vec2f(v.x+.033*sin(12.*v.y),v.y*1.48);
        let r=length(at)/(.074+.134*hash(grid));
        let wet=(1.-smoothstep(.86,1.,r))*step(.39,hash(grid+9.));
        let rim=exp(-9.*abs(r-.83))*(.22+.16*sign(v.y));
        let glint=exp(-32.*length(at+vec2f(.043,.061)));
        let trail=exp(-27.*abs(v.x))*smoothstep(.03,.16,v.y)*(1.-smoothstep(.21,.41,v.y));
        c=c*(1.-.71*wet)+tint*(wet*(rim+1.86*glint)+.21*trail*speed);
        drops+=wet*.18;
    }
    return distant(c,.84-drops);
}

/// Un même horizon pour la rive et son reflet. Les rides lointaines se
/// fondent progressivement afin d'éviter le scintillement près de l'horizon.
fn seascape(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let sunset=k==55;
    let ice=k==56;
    let t=u.fx.y;
    let q=ray.xy/ray.z+vec2f(0.,.11*u.b.x);
    let depth=abs(q.y);
    let surface=vec2f(q.x*7.,13.*log(.08+depth))+eye.xz*.49;
    let swell=cloud(surface+vec2f(.19*t,-.52*t));
    let ripple=noise(surface*vec2f(4.,3.)+3.*swell+.91*t);
    let water=q.y<0.;
    let amp=select(.058,.17,sunset)*smoothstep(.0,.076,depth);
    let s=vec2f(q.x,depth)+select(vec2f(0.),amp*vec2f(.5*(swell-.5),swell+.52*ripple-.76),water&&!ice);
    let sun=length(s-vec2f(select(.075,.187,sunset),.136)+.013*eye.xy);
    let cloudbank=cloud(s*vec2f(4.,16.)+vec2f(.019*t,.0)+eye.xz*.052);
    let high=select(vec3f(.073,.21,.37),vec3f(.157,.071,.241),sunset);
    let low=select(vec3f(.94,.86,.72),vec3f(1.,.64,.23),sunset);
    var sky=mix(high,low,exp(-6.*abs(s.y-.02)));
    sky+=tint*(.48*smoothstep(.42,.88,cloudbank)+.54*exp(-8.*sun));
    let disk=1.-smoothstep(.0,2.*footprint(1.),sun-select(.028,.057,sunset));
    sky+=vec3f(1.,.87,.63)*(disk+.97*exp(-19.*sun));
    if !sunset {
        for(var i=2;i>=0;i--){
            let f=f32(i);
            let x=s.x+eye.x/(8.+f*6.)+.027*sin(eye.z*.13);
            let coord=abs(fract(.21+x*.31+.09*f)*2.-1.);
            let y=select(.95+s.y*1.7-.39*abs(x)-.065*f,.89+s.y*1.29-.72*abs(x)-.074*f,ice);
            let peak=specimen(10,vec2f(coord,y),footprint(1.));
            let rock=mix(vec3f(.17,.26,.34),tint*.74,f*.5);
            let air=select(vec3f(.21,.26,.34),tint*.31,ice);
            sky=sky*(1.-peak.a)+peak.rgb*rock+air*(.34+.43*f)*peak.a;
        }
        let edge=cloud(vec2f(14.*s.x+.71*eye.x,2.));
        let shore=edge*(.027+.17*abs(s.x));
        sky=mix(tint*(.05+.14*edge),sky,smoothstep(shore,shore+.004,s.y));
        if ice {
            let v=vec2f(abs(s.x),s.y);
            let cut=cloud(v*vec2f(11.,8.)+vec2f(eye.x*.93+v.y*6.,0.));
            let crack=cloud(v*vec2f(41.,28.)+vec2f(eye.x*3.47+v.y*19.,cut*2.));
            let lip=.48*v.x-.082+.105*cut+.033*crack;
            let glacier=tint*(.09+.38*cut+.26*crack)+vec3f(.58,.78,.85)*(.92*exp(-34.*abs(lip-v.y))+.21*exp(-54.*abs(cut+.21*crack-.65)));
            sky=mix(sky,glacier,1.-smoothstep(lip,lip+.007,v.y));
        } else {
            let coord=s.x*26.+eye.x*2.+.34*noise(vec2f(13.*s.x,3.));
            let tree=specimen(12,vec2f(fract(coord)*.76+.12,(s.y-shore+.017)/(.016+.075*hash(vec2f(coord,0.)))),footprint(1.)*22.);
            sky=sky*(1.-tree.a)+tree.rgb*.28;
        }
        sky+=tint*.34*exp(-38.*s.y);
    }
    if !water {return distant(sky,.84-.49*disk);}
    if ice {
        let v=q*vec2f(4.,8.)+eye.xz*.14;
        let split=abs(cloud(v+2.*swell)-.52);
        let frost=.31*swell+.14*ripple+.32*exp(-89.*split);
        return vec4f(sky*.26+tint*frost,0.);
    }
    let path=exp(-abs(s.x-select(.075,.187,sunset)+.013*eye.x)*select(32.,17.,sunset));
    let glint=path*smoothstep(.53,.86,ripple)*(.6+swell);
    let reflection=sky*(.59+.56*swell+.17*ripple)+low*glint*2.;
    return vec4f(reflection*u.b.w+tint*.046,0.);
}

/// Plans atmosphériques, roche et îles suspendues dans le repère du projet.
fn lagoon(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let q=ray.xy/ray.z;
    if k==53 {return rainyPane(q+.061*eye.xy);}
    if k<=56 {return seascape(eye,ray,k);}
    let n=cloud(q*vec2f(4.,8.)+.041*eye.xz);
    let halo=exp(-4.*length(q+vec2f(.16,-.17)));
    let haze=vec3f(.57,.71,.83)+vec3f(.46,.29,.12)*halo;
    var room=distant(haze*(.59+.51*n),.86);
    if k==57 {room=distant(tint*(.27+.79*halo+.43*n),.87);}
    if k==58 {room=distant(tint*(.56+.61*halo+.45*n),.8);}
    for(var i=6;i>=0;i--){
        let layer=floor(eye.z/3.6)+1.+f32(i);
        let dz=3.6*layer-eye.z;
        let d=dz/ray.z;
        let p=eye.xy+ray.xy*d;
        let fade=smoothstep(.71,3.8,d)*(1.-smoothstep(15.,25.2,dz));
        let mist=exp(-d*(.023+.113*u.b.y));
        if fade==0. {continue;}
        let stone=.71*noise(p*.57+layer)+.29*noise(p*1.39-layer);
        let edge=footprint(d);
        if k==57 {
            let smoke=cloud(p*vec2f(.27,.47)+vec2f(t*.057,layer)+stone*1.72);
            let density=smoothstep(.21,.82,smoke);
            let light=exp(-.51*length(p-vec2f(-1.3,3.)));
            let color=mix(vec3f(.103,.116,.24),tint,stone*.73)+vec3f(.84,.59,.39)*light;
            room=mix(room,vec4f(color,0.),density*fade*(.22+.64*mist));
        } else if k==58 {
            let portal=length((p-vec2f(0.,1.61))*vec2f(.83,1.))-.81-1.6*stone;
            if portal< -edge {continue;}
            let rock=noise(p*4.3+stone*2.);
            let rim=portal-.57*rock-.096*noise(p*26.);
            let glow=exp(-3.2*abs(rim))*(.21+rock*rock);
            let wall=vec3f(.13,.135,.17)*rock*(.56+.61*noise(p*23.))+tint*(glow+.041*stone);
            room=mix(room,vec4f(mix(tint*.37,wall,mist),0.),smoothstep(-edge,edge,rim)*fade);
        } else {
            let lane=p.x/6.+.125*(hash(vec2f(layer,19.))-.5);
            let seed=hash(vec2f(lane,layer));
            let x=(fract(lane)-.5)*6.;
            let h=p.y-1.28-1.83*sin(layer*47.+seed*4.)-1.5*(seed-.5)-.085*sin(t*.71+layer);
            let r=.86+.83*seed;
            if h>1.5*r || h< -3.2 || abs(x)>r+.48 {continue;}
            let detail=.73*noise(p*vec2f(4.4,1.39)+seed)+.27*noise(p*8.);
            let top=h-.19*(stone-.5)-.063*noise(p*16.);
            let side=abs(x)-r-.74*min(h,0.)+.69*(detail-.5);
            let shape=max(side,top);
            let grass=mix(.36,1.07,detail)*tint;
            let cliff=vec3f(.42,.34,.29)*(.27+.91*detail)*(.79-.21*x)*(.56+.82*noise(p*vec2f(13.,7.)+stone*2.));
            let land=mix(cliff,grass,smoothstep(-.23,-.034,top));
            let cover=1.-smoothstep(-edge,edge,shape);
            room=mix(room,vec4f(mix(haze,land,mist),0.),cover*fade);
            let tree=specimen(select(0,12,seed>.66),vec2f(.5+(x+.19)/r,(h+.17)/((.72+.57*seed)*r)),edge/r);
            room=plantOver(room,tree,vec3f(.87,1.,.79),haze,mist,fade);
            let stream=exp(-12.*abs(x-.71*r+.066*detail))*smoothstep(-3.,-.3,h)*(1.-smoothstep(-.1,.03,h));
            room=mix(room,vec4f(haze,0.),stream*fade*mist*(.4+.41*noise(p*vec2f(27.,2.)+t)));
        }
    }
    return room;
}

/// Enluminure végétale et filets de dorure, sans simuler d'écriture.
fn vellum(p:vec2f,gold:bool,px:f32)->vec3f {
    let tint=u.tint.rgb;
    let box=abs(p);
    let border=max(box.x,box.y);
    let n=cloud(p*4.7);
    let grain=noise(p*171.)*(1.-smoothstep(.004,.023,px));
    let fibers=noise(p*vec2f(39.,147.));
    let base=select(tint*.78,vec3f(.017,.077,.118),gold);
    var c=base*(.55+.45*n+.09*grain+.084*fibers-.17*border);
    let edge=min(abs(border-.941),abs(border-.773));
    let frame=1.-smoothstep(.004,.008+px,edge);
    let curl=sin(p.x*39.)*cos(p.y*27.);
    let band=ornament(p*vec2f(7.,4.7)+.031*curl);
    let corner=length(box-vec2f(.72));
    let a=atan2(box.y-.72,box.x-.72001);
    let rosette=abs(corner-.143-.031*cos(10.*a));
    let foil=mix(vec3f(.97,.56,.14),tint,.48)*(.73+.49*n+.22*grain);
    let pigment=select(vec3f(.19,.084,.032),foil,gold);
    let trim=smoothstep(.78,.801,border)*(1.-smoothstep(.914,.937,border));
    c=mix(c,pigment,.8*trim);
    c=mix(c,select(foil,vec3f(.033,.14,.186),gold),trim*band);
    c+=foil*(frame+.86*exp(-84.*rosette)+.38*exp(-93.*abs(corner-.084)));
    return c*(1.-.48*smoothstep(.925,1.,border));
}

/// Double page courbée autour de la couture, avec ombre portée sur le cuir.
fn manuscript(eye:vec3f,ray:vec3f,gold:bool)->vec4f {
    let q=ray.xy/ray.z;
    let d=12.+.89*sin(.38*eye.z);
    let extent=mix(vec2f(1.42,2.21),vec2f(1.57,1.51),smoothstep(.76,1.68,u.rect.w/u.rect.z));
    let p=(q+vec2f(eye.x,eye.y-1.46)/d)*extent*(1.+.037*sin(eye.z*.44));
    let fold=abs(p.x);
    let v=vec2f(fold*2.-1.,p.y-.055*sin(fold*3.14)+.03);
    let edge=max(abs(v.x),abs(v.y));
    let leaf=1.-smoothstep(.997,1.012,edge);
    let sheen=.56+.47*sin(.48+fold*3.14)-.51*exp(-26.*fold);
    let page=vellum(v,gold,footprint(2.5))*sheen;
    let light=exp(-6.*abs(p.x-.42+.19*p.y+.17*eye.x));
    let leather=vec3f(.073,.032,.016)*(.38+cloud(p*7.));
    let cover=leather+u.tint.rgb*.31*exp(-43.*abs(edge-1.023));
    let c=mix(cover,page+u.tint.rgb*.19*light,leaf);
    let window=1.-smoothstep(.31,.77,length(p*vec2f(1.,.86)));
    return distant(c,window*.88);
}

/// Feuilles en suspension, rayonnages circulaires et reliefs en papier découpé.
fn paper(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    if k==61||k==63 {return manuscript(eye,ray,k==63);}
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let sky=q+eye.xy*.017;
    let sun=length(sky-vec2f(.18,.18));
    let glow=exp(-4.*length(sky-vec2f(-.19,.25)));
    var room=distant(vec3f(.029,.017,.024)+tint*(.096+.75*glow),.91);
    if k==64 {
        let c=mix(vec3f(.24,.43,.57),tint,smoothstep(.04,.41,.42-sky.y));
        room=distant(c+vec3f(1.,.56,.21)*(.51*exp(-9.*sun)+1.-smoothstep(.063,.066,sun)),.84);
    }
    for(var i=8;i>=0;i--){
        let layer=floor(eye.z/2.5)+f32(i)+1.;
        let dz=layer*2.5-eye.z;
        let d=dz/ray.z;
        let p=eye.xy+ray.xy*d;
        let pos=p-vec2f(0.,1.46);
        let seed=hash(vec2f(layer,27.));
        let fade=smoothstep(.57,2.8,d)*(1.-smoothstep(14.,22.5,dz));
        let edge=footprint(d);
        let air=exp(-d*(.023+.085*u.b.y));
        if k==64 {
            let ridge=.34*sin(.79*p.x+layer)+.73*noise(vec2f(p.x*.62,layer));
            let h=p.y-ridge-.31+.19*cos(layer)-.059*dz+.027*noise(p*26.);
            let dye=mix(vec3f(.064,.19,.28),tint,.14+.72*seed);
            let sheet=dye*(.83+.104*noise(p*53.)+.62*exp(-37.*abs(h)));
            let cut=(1.-smoothstep(-edge,edge,h))*smoothstep(2.6,3.8,d);
            room=mix(room,vec4f(mix(tint*.88,sheet,air),0.),cut*fade);
            room*=vec4f(vec3f(1.-.29*fade*exp(-8.*abs(h-.04))),1.);
        } else if k==62 {
            let r=length(pos);
            let a=fract(atan2(pos.y,pos.x+.00001)/6.283185+seed)*32.;
            let id=hash(vec2f(a,layer));
            let h=(r-1.88+.24*id)/(1.31+.24*id);
            let book=binding(vec2f(fract(a),h),id,edge*2.);
            let rim=min(abs(h-.015),abs(h-.985));
            let mask=smoothstep(.0,.017+edge,min(h,1.-h));
            let color=book*(.93+1.13*glow)+tint*.68*exp(-42.*rim);
            room=mix(room,vec4f(color*air,0.),mask*fade);
        } else {
            let t=u.fx.y;
            let grid=pos/3.6+seed;
            let id=hash(grid);
            let theta=(id-.5)*3.7+.23*t;
            let m=mat2x2f(cos(theta),sin(theta),-sin(theta),cos(theta));
            let center=(floor(grid)+.5-seed)*3.6+vec2f(.47*(id-.5),.23*sin(t*.71+id*57.));
            var v=m*(pos-center);
            v.x*=1.24+.32*sin(t*.68+layer);
            v.y+=.091*sin(v.x*5.+layer+.69*t);
            let uv=v/vec2f(.59,.77);
            let mask=1.-smoothstep(1.-edge,1.+edge,max(abs(uv.x),abs(uv.y)));
            let weight=fade*smoothstep(1.33,2.38,length(center))*mask*step(.38,id)*(1.-smoothstep(9.,19.,d));
            if weight>0. {
                let page=vellum(uv,false,edge)*(1.12+.32*cos(v.x*6.+layer)+.39*glow);
                room=mix(room,vec4f(page,0.),weight*air);
            }
        }
    }
    return room;
}

struct Projection { uv:vec2f, q:vec2f, eye:vec3f, ray:vec3f }

/// Inverse la pose de la caméra dans le repère logique du projet.
fn cameraPoint(uv:vec2f)->vec2f {
    let a=u.camera.x;
    let b=u.camera.y;
    return mat2x2f(a,-b,b,a)*(uv*u.size.xy-u.camera.zw)/dot(u.camera.xy,u.camera.xy)/u.size.xy;
}

/// Les décors sont toujours peints sur toute la texture du fond.
fn project(pos:vec4f)->Projection {
    let uv=cameraPoint(pos.xy/u.rect.zw);
    let a=u.a.x;
    let yaw=.145*sin(a);
    let eye=vec3f(1.36*sin(a),1.46+u.b.x+.08*sin(a*1.8),u.a.y+.86*(1.-cos(a)));
    let q=(uv-.5)*vec2f(1.,-u.rect.w/u.rect.z)/u.a.w;
    var ray=vec3f(q.x*cos(yaw)+sin(yaw),q.y-.035,cos(yaw)-q.x*sin(yaw));
    if u.angles.x!=0. || u.angles.z!=0. {
        // Tangage puis lacet dans le repère de lecture. Les travées sont ordonnées vers +Z.
        let tilt=mat2x2f(u.angles.y,-u.angles.x,u.angles.x,u.angles.y)*vec2f(q.y-.035,1.);
        let turn=mat2x2f(u.angles.w,-u.angles.z,u.angles.z,u.angles.w)*vec2f(q.x,tilt.y);
        ray=vec3f(dot(turn,vec2f(cos(yaw),sin(yaw))),tilt.x,max(.05,dot(turn,vec2f(-sin(yaw),cos(yaw)))));
    }
    return Projection(uv,q,eye,ray);
}

/// Les bords de la composition proviennent uniquement de la texture des médias.
fn cameraSample(p:vec2f,edge:f32,soft:f32,depthBlur:f32,front:bool)->vec4f {
    // Sur DX12, les deux tests avec || pouvaient classer toute la composition hors cadre.
    let outside=any(p!=saturate(p));
    var uv=p;
    var blur=depthBlur;
    if outside {
        if edge==5. {return vec4f(0.);}
        if edge<=1. {uv=1.-abs(fract(p*.5)*2.-1.);}
        if edge==2. {uv=fract(p);}
        if edge==3. {uv=.5+(p-.5)*.57;blur=max(soft,.001);}
    }
    let base=front&&outside;
    var result=vec4f(0.);
    let count=select(1,13,blur>0.);
    for(var i=0;i<count;i++){
        let angle=f32(i)*2.39996;
        let s=uv+vec2f(cos(angle),sin(angle))*sqrt(f32(i))*.008*blur;
        if base {
            result+=textureSampleLevel(plate,linear_filter,clamp(s,vec2f(0.),vec2f(1.)),0.);
        } else {
            let at=clamp(u.rect.xy+s*u.rect.zw,u.rect.xy+.5,u.rect.xy+u.rect.zw-.5);
            result+=textureSampleLevel(source,linear_filter,at/u.size.zw,0.);
        }
    }
    return result/f32(count);
}

/// Les déformations de la vidéo sur le plan dépendent des facettes traversées.
fn videoPlane(p:vec2f,through:f32)->vec3f {
    var v=(p-u.platePose.zw/u.size.xy)/u.platePose.x;
    if u.fx.z==6. || u.fx.z==43. || u.fx.z==56. {
        let slope=smoothstep(.30,.70,p.x)*2.-1.;
        v+=vec2f(.031*slope,-.012)*(1.-through);
    }
    let outside=any(p<vec2f(0.))||any(p>vec2f(1.));
    return cameraSample(v,select(u.media.x,u.mode.z,outside),select(u.media.y,u.mode.w,outside),u.media.z,false).rgb*u.media.w;
}

/// Applique la lumière et compose le décor avec les médias déjà peints.
fn illuminate(v:Projection,sample:vec4f)->vec4f {
    let p=v.uv;
    var c=sample.rgb;
    if u.b.z>0. {c+=motes(v.eye,v.ray)*u.tint.rgb;}
    // Assombrissement progressif de la zone de lecture et compression des hautes lumières.
    let center=v.q*vec2f(1.7,3.8);
    let veil=1.-.5*exp(-2.2*dot(center,center));
    let radiance=max(vec3f(0.),c*veil*u.tint.a*(1.-.6*dot(p-.5,p-.5)));
    let peak=max(radiance.r,max(radiance.g,radiance.b));
    let shoulder=max(0.,peak-.76);
    let room=vec4f(radiance*(1.-shoulder*shoulder/((.24+shoulder)*max(.76,peak))),saturate(sample.w));
    if u.fx.x==0. {return vec4f(room.rgb,1.);}
    if u.fx.x==1. {
        let plane=(p-u.platePose.zw/u.size.xy)/u.platePose.x;
        let video=cameraSample(plane,u.mode.z,u.mode.w,0.,false).rgb;
        let screen=1.-(1.-video)*(1.-room.rgb);
        return vec4f(mix(video,select(room.rgb,screen,u.mode.y==1.),u.options.z),1.);
    }
    if room.w<=0. {return vec4f(room.rgb,1.);}
    var transmission=vec3f(room.w);
    if u.fx.z==6. {transmission*=1.-.36*u.b.y;}
    if u.fx.z==7. {transmission*=vec3f(.45,.87,1.);}
    return vec4f(room.rgb+videoPlane(p,room.w)*transmission,1.);
}

/// Regroupe les petits décors indépendants du catalogue.
@fragment fn rooms(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    let eye=v.eye;
    let ray=v.ray;
    var room=vec4f(0.);
    switch i32(u.fx.z) {
        case 6: {room=crystals(eye,ray);}
        case 7: {room=underwater(eye,ray);}
        case 8: {room=library(eye,ray);}
        case 9: {room=desertNight(eye,ray);}
        case 11: {
            let wall=smoothstep(-.29,-.18,ray.y+u.b.x*.14);
            room=vec4f(studio(eye,ray)*select(1.,1.-.8*wall,u.fx.x==2.),wall*.9);
        }
        default: {}
    }
    return illuminate(v,room);
}

/// Cours et galeries.
@fragment fn architecture(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,arcade(v.eye,v.ray,i32(u.fx.z)));
}

/// Forêts et oasis.
@fragment fn plants(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    let k=i32(u.fx.z);
    return illuminate(v,grove(v.eye,v.ray,k,plantBackground(v.eye,v.ray,k)));
}

/// Prés et vallées.
@fragment fn fields(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    let k=i32(u.fx.z);
    let bg=plantBackground(v.eye,v.ray,k);
    if k==26 || k==31 {return illuminate(v,meadow(v.eye,v.ray,k==31,bg));}
    return illuminate(v,valley(v.eye,v.ray,k==30,bg));
}

/// Nuages de jour, de crépuscule et d'orage.
@fragment fn cloudScenes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,cloudscape(v.eye,v.ray.xy/v.ray.z,i32(u.fx.z)));
}

/// Aurores et reflets sur l'océan.
@fragment fn polarScenes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,polarSky(v.eye,v.ray,u.fx.z==40.));
}

/// Ciels et nébuleuses.
@fragment fn skyScenes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    let k=i32(u.fx.z);
    let p=skyPoint(v.eye,v.ray);
    let c=starField(v.eye,v.ray,p,k);
    if k==3 {return illuminate(v,distant(c,.88));}
    return illuminate(v,distant(c+starCloud(p,v.eye,k),.93));
}

/// Éclipse, météores et planète.
@fragment fn orbits(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,cosmos(v.eye,v.ray,i32(u.fx.z)));
}

/// Matières et volumes abstraits.
@fragment fn shapes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,abstractScene(v.eye,v.ray,i32(u.fx.z)));
}

/// Plans d’eau et paysages insulaires.
@fragment fn waterScenes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,lagoon(v.eye,v.ray,i32(u.fx.z)));
}

/// Feuillets et manuscrits.
@fragment fn books(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let v=project(pos);
    return illuminate(v,paper(v.eye,v.ray,i32(u.fx.z)));
}

/// Exclut le pourtour du lecteur des effets de premier plan.
fn outsideFrame(pixel:vec2f,uv:vec2f)->bool {
    return any(uv<vec2f(0.)) || any(uv>vec2f(1.)) || any(pixel<u.clip.xy) || any(pixel>=u.clip.zw);
}

/// Sans décor, la caméra ne lit que les médias ou la composition.
@fragment fn camera(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let uv=(pos.xy-u.rect.xy)/u.rect.zw;
    if outsideFrame(pos.xy,uv) {return textureLoad(source,vec2i(pos.xy),0);}
    let p=cameraPoint(uv);
    if u.mode.x==0. {return cameraSample(p,u.mode.z,u.mode.w,0.,u.mode.y==1.);}
    return vec4f(videoPlane(p,1.),1.);
}

/// L'alpha nul ajoute seulement la lumière au contenu déjà présent.
@fragment fn frontDust(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let uv=(pos.xy-u.rect.xy)/u.rect.zw;
    if outsideFrame(pos.xy,uv) {discard;}
    let q=(uv-.5)*vec2f(1.,-u.rect.w/u.rect.z);
    let at=q*11.+vec2f(2.7*sin(u.a.x),u.a.y*.8+u.fx.y*.18);
    let r=length(fract(at)-.5);
    let glow=step(1.-u.b.z*.45,hash(at))*exp(-170.*r*r)*smoothstep(.06,.3,length(q));
    return vec4f(glow*.21*u.tint.rgb*u.options.z,0.);
}

/// Flou de la fenêtre, indépendant des effets d'écran du projet.
@fragment fn backdrop(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let original=textureLoad(source,vec2i(pos.xy),0);
    if outsideFrame(pos.xy,(pos.xy-u.rect.xy)/u.rect.zw) {return original;}
    let sigma=clamp(max(u.a.x,u.a.y),1.,16.);
    let axis=sign(u.a.xy);
    let lo=max(u.rect.xy,u.clip.xy)+.5;
    let hi=min(u.rect.xy+u.rect.zw,u.clip.zw)-.5;
    var sum=original;
    var total=1.;
    // Chaque lecture bilinéaire regroupe deux pixels adjacents.
    for(var x=1.5;x<=3.*sigma;x+=2.) {
        let weight=2.*exp(-.5*x*x/(sigma*sigma));
        let offset=axis*x;
        sum+=weight*(textureSampleLevel(source,linear_filter,clamp(pos.xy+offset,lo,hi)/u.size.zw,0.)
                   +textureSampleLevel(source,linear_filter,clamp(pos.xy-offset,lo,hi)/u.size.zw,0.));
        total+=2.*weight;
    }
    return sum/total;
}

/// Modes normal, écran, addition et produit. Les distorsions lisent toujours le résultat inférieur.
@fragment fn fs(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let original=textureLoad(source,vec2i(pos.xy),0);
    let uv=(pos.xy-u.rect.xy)/u.rect.zw;
    if outsideFrame(pos.xy,uv) {return original;}
    var opacity=u.fx.z;
    if u.options.y>0. {opacity*=1.-u.options.y*textureSampleLevel(protection,linear_filter,pos.xy/u.size.zw,0.).r;}
    if opacity<=0. {return original;}
    let base=encoded(original.rgb);
    let k=i32(u.fx.x);
    let aspect=u.rect.zw/min(u.rect.z,u.rect.w);
    let c=render(uv,base,k,u.fx.y,aspect);
    let post=k==1 || (k>=8 && k<=11) || k>=18;
    var result=mix(base,c,u.tint.w);
    if !post {
        let light=c*u.tint.w;
        result=mix(base,u.tint.rgb,clamp(max(light.r,max(light.g,light.b)),0.,1.));
        if u.options.x==1. {result=base+(1.-base)*light;}
        if u.options.x==2. {result=base+light;}
        if u.options.x==3. {result=base*(1.-light);}
    }
    var final_color=mix(base,clamp(result,vec3f(0.),vec3f(1.)),opacity);
    if u.options.w>0. {
        final_color=select(final_color/12.92,pow((final_color+.055)/1.055,vec3f(2.4)),final_color>vec3f(.04045));
    }
    return vec4f(final_color,1.);
}
