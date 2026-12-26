// Écran en coordonnées du projet. Les huit réglages sont ordonnés par le catalogue TypeScript.
struct Params {
    rect: vec4f, clip: vec4f, size: vec4f, fx: vec4f,
    tint: vec4f, a: vec4f, b: vec4f, options: vec4f, camera: vec4f, media:vec4f, platePose:vec4f, mode:vec4f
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

/// Hachage entier stable sur les différents backends.
fn hash(p:vec2f)->f32 {
    let k=bitcast<vec2u>(vec2i(floor(p)));
    var h=k.x*1597334677u+k.y*3812015801u+u32(u.fx.w)*1013904223u;
    h=(h^(h>>16u))*2246822519u;
    h=(h^(h>>13u))*3266489917u;
    return f32(h^(h>>16u))/4294967296.;
}

/// Bruit de valeur interpolé, continu même aux frontières des cellules.
fn noise(p:vec2f)->f32 {
    let f=fract(p);
    let s=f*f*(3.-2.*f);
    return mix(mix(hash(p),hash(p+vec2f(1,0)),s.x),mix(hash(p+vec2f(0,1)),hash(p+1.),s.x),s.y);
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
    let visible=step(hash(id+31.),a.x*1.23)*life*select(1.,1.-smoothstep(.76,.99,abs(f.y)*2.),moving);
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

/// Modes normal, écran, addition et produit. Les distorsions lisent toujours le résultat inférieur.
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

/// Horizon et plans étagés dans un paysage ouvert.
fn horizon(eye:vec3f,ray:vec3f,desert:bool)->vec4f {
    let q=ray.xy/ray.z;
    let sun=length(q-vec2f(.28,.155)+.011*eye.xy);
    var c=select(mix(vec3f(.54,.62,.75),vec3f(.062,.16,.33),smoothstep(-.16,.33,q.y)),galaxy(q)*.7+vec3f(.28,.11,.053)*exp(-6.*abs(q.y+.08)),desert);
    var transmission=.90-.36*u.b.y;
    if u.fx.x==2. {c*=1.-transmission;}
    c+=u.tint.rgb*(.25*exp(-5.*sun)+1.-smoothstep(.032,.034,sun));
    if desert {c+=vec3f(.78,.51,.21)*exp(-14.*sun);}
    for(var i=4;i>=0;i--){
        let d=f32(i);
        let depth=4.+5.*d;
        let p=q+vec2f(eye.x,eye.y-.5)/(depth+1.)+vec2f(d*7.,-.03*eye.z/(depth+1.));
        let n=cloud(vec2f(p.x*3.+u.fx.w,d*7.+p.y*2.7));
        let ridge=q.y+.23-.036*d+u.b.x*.13;
        if desert {
            let dune=ridge+.079*sin(p.x*6.+d*23.)+.038*n+.034*sin(11.*p.x+d*.8);
            let sand=noise(p*vec2f(18.,101.)+ridge*2.);
            let ripples=.04*sin(381.*dune+4.*n)*(1.-smoothstep(.001,.006,footprint(1.)));
            let slip=smoothstep(-.032,.017,.087*cos(p.x*6.+d*23.)+.048*cos(11.*p.x+d*.8));
            let shade=(.037+.046*d+.153*slip+.052*cos(p.x*6.+d*23.))*(.69+.38*n+.18*sand+ripples);
            transmission*=smoothstep(-.003,0.,dune);
            c=mix(c,u.tint.rgb*shade+vec3f(.035,.025,.048)+.16*u.tint.rgb*exp(-68.*abs(dune)),1.-smoothstep(-.003,0.,dune));
        } else {
            let cover=.32*n-ridge-.087+.045*noise(p*53.);
            let rim=exp(-22.*abs(cover));
            transmission*=1.-smoothstep(-.055,.035,cover);
            c=mix(c,vec3f(.075,.115,.22)+u.tint.rgb*(.23*n+.37*rim+.055*d),smoothstep(-.055,.035,cover));
        }
    }
    return vec4f(c,transmission);
}

/// Lignes de fuite sur les deux murs latéraux de la bibliothèque.
fn library(eye:vec3f,ray:vec3f)->vec4f {
    let side=select(-2.2,2.2,ray.x>0.);
    let d=min(60.,abs(side-eye.x)/max(.001,abs(ray.x)));
    let p=eye.yz+ray.yz*d;
    let unit=fract(p*vec2f(1.7,.32));
    let grain=hash(floor(p*vec2f(1.7,11.)));
    let book=fract(p.y*11.);
    let wood=vec3f(.29,.133,.046);
    var c=wood*.45;
    if unit.y>.058 && unit.x>.09 {
        c=mix(vec3f(.035,.058,.068),wood,grain)*(1.-.67*smoothstep(.86,.95,book));
        if unit.x>.7+.28*grain {c*=.1;}
        if abs(unit.x-.23)<.023 {c+=u.tint.rgb*.33;}
    }
    let light=exp(-8.*length(vec2f((unit.y-.5)*2.,p.x-2.27)));
    let binding=.69+.31*sin(3.14159*book);
    c*=binding*(.74+.39*noise(p*vec2f(14.,55.)));
    c+=u.tint.rgb*(light*2.+exp(-28.*unit.y)*.3);
    if p.x<0. {
        let tiles=(eye.z-ray.z*eye.y/ray.y)*.55;
        c=wood*(.34+.1*cos(tiles*6.28))+.018*u.tint.rgb*exp(-abs(ray.x)*7.);
    }
    let wallDepth=min(d,eye.y/max(-ray.y,.0001));
    let opening=smoothstep(4.8,5.1,wallDepth*ray.z);
    let transmission=opening*(1.-.4*u.b.y);
    c=mix(vec3f(.023,.018,.024),c,exp(-d*(.031+.12*u.b.y)));
    return vec4f(c*select(1.,1.-transmission,u.fx.x==2.),transmission);
}

/// Prismes translucides à facettes et éclats réfléchis sur le sol.
fn crystals(eye:vec3f,ray:vec3f)->vec4f {
    var transmission=1.;
    var c=vec3f(.018,.014,.057)+.08*u.tint.rgb;
    for(var i=6;i>=0;i--){
        let z=(floor(eye.z/2.5)+1.+f32(i))*2.5;
        let d=(z-eye.z)/ray.z;
        let p=eye.xy+ray.xy*d;
        let y=abs(p.y);
        let id=floor(p.x/2.5);
        let n=hash(vec2f(id,z+u.fx.w));
        let x=fract(p.x/2.5)-.5+.13*(n-.5)*y;
        let shape=max(abs(x)*2.1-.36,y-1.1-2.4*n+abs(x)*4.);
        let reflection=select(u.b.w*.6,1.,p.y>=0.);
        let weight=reflection*smoothstep(.25,1.3,d)*(1.-smoothstep(11.,16.8,d))*exp(-d*.065);
        let facet=select(.13,.36,x>0.)+exp(-85.*abs(x))*.6;
        let fuzz=.003+footprint(d);
        let cover=weight*.6*(1.-smoothstep(-fuzz,fuzz,shape));
        transmission*=1.-cover;
        c=mix(c,u.tint.rgb*facet*(.79+.41*noise(p*4.))+vec3f(.25*exp(-38.*abs(y-1.1-2.4*n+abs(x)*4.))),cover);
        c+=u.tint.rgb*exp(-42.*abs(shape))*weight;
    }
    return vec4f(c,transmission);
}

/// Courbe continue entre le sol et le mur du cyclorama.
fn studio(eye:vec3f,ray:vec3f)->vec3f {
    let q=ray.xy/ray.z+vec2f(.06*eye.x,u.b.x*.14);
    let shadow=exp(-length(vec2f(q.x*4.,(q.y+.21)*36.)));
    let c=.38+.25*smoothstep(-.17,.23,q.y)-.17*length(q)+.13*exp(-6.*abs(q.y+.3));
    return u.tint.rgb*(c-.22*shadow+.021*(noise(q*19.)-.5));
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
fn natureScene(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let bg=landscape(ray.xy/ray.z+.012*eye.xy,k);
    if k==26 || k==31 {return meadow(eye,ray,k==31,bg);}
    if k==25 || k==30 {return valley(eye,ray,k==30,bg);}
    return grove(eye,ray,k,bg);
}


/// Reflet dans le plan d'eau avec rides ancrées au sol.
fn reflectedSky(eye:vec3f,ray:vec3f)->vec2f {
    let v=ray.xy/ray.z;
    if v.y>=0. {return v;}
    let p=eye.xz+ray.xz*eye.y/max(.0001,-ray.y);
    let wave=noise(p*vec2f(3.,21.)+vec2f(0.,u.fx.y*.75))-.5;
    return vec2f(v.x+wave*v.y*.21,-v.y*(1.+wave*.18));
}

/// Ciel éloigné et voiles plus proches, projetés à des profondeurs distinctes.
fn cosmos(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    var q=ray.xy/ray.z;
    if k==40 {q=reflectedSky(eye,ray);}
    let p=q+.017*eye.xy;
    let sky=galaxy(p);
    var c=sky*.56;
    let center=p-vec2f(.19,.16);
    let r=length(center);
    let n=cloud(p*6.+u.fx.w);
    var through=.93;
    switch k {
        case 32,40: {
            for(var i=1;i<=3;i++){
                let f=f32(i);
                let x=p.x+.041*eye.x*f;
                let wave=.15+.091*sin(5.*x+f+t*.13)+.061*sin(12.*x+f*2.);
                let y=p.y-wave+.039*f;
                let streak=noise(vec2f(120.*x+y*4.,f+u.fx.w))*(.69+.66*n);
                c+=mix(tint,vec3f(.49,.12,.89),smoothstep(.0,.24,y))*smoothstep(-.03,.026,y)*exp(-9.*abs(y))*(.21+.53*streak);
            }
            if k==40 {
                c+=vec3f(.88,.95,1.)*(1.-smoothstep(.041,.045,r));
                if ray.y<0. {c*=u.b.w; through=0.;}
            }
        }
        case 33,35: {
            let band=abs(p.y-p.x*.48+.32*n-.132);
            let dust=cloud(p*23.+n*1.9+eye.xz*.08);
            let gas=mix(vec3f(.22,.086,.41),tint,dust);
            if k==33 {
                c+=gas*(.11+.87*exp(-14.*abs(n-.55)))*dust*1.55;
            } else {
                let grains=hash(p*882.);
                c+=gas*exp(-10.*band)*(.29+grains*grains+dust)*smoothstep(.28,.65,n);
            }
        }
        case 34: {
            let disk=p-vec2f(.0,.092);
            let ring=length(disk);
            let corona=noise(disk/max(.00001,ring)*21.+t*.047);
            let flare=exp(-19.*abs(ring-.159))*(.26+.54*corona);
            c+=tint*(flare+1.6*exp(-240.*abs(ring-.16))+.44*exp(-27.*length(disk-vec2f(.122,.101))));
            c*=smoothstep(.154,.158,ring);
            through*=smoothstep(.154,.158,ring);
        }
        case 36: {
            let grid=mat2x2f(.84,.54,-.54,.84)*p*vec2f(2.7,8.)+vec2f(.42*t,0.)+eye.xz*.08;
            let f=fract(grid);
            let y=abs(f.y-.2-.6*hash(grid));
            c+=tint*step(.61,hash(grid+32.))*exp(-58.*y-5.*f.x)*smoothstep(.0,.018,f.x)*1.84;
        }
        case 37: {
            let body=p-vec2f(.228,.16)+eye.xy*.018;
            let radius=length(body);
            let orbit=length(vec2f(body.x,3.8*(body.y-.22*body.x)));
            let z=sqrt(max(.0,.103*.103-radius*radius));
            let diffuse=max(.0,dot(vec3f(body,z),vec3f(-.7,.67,.24))*10.);
            let planet=tint*(.08+diffuse)*(.81+.13*sin(body.y*290.+n*22.));
            c=mix(planet,c,smoothstep(.102,.104,radius));
            if body.y<body.x*.22||radius>.103 {c+=tint*(.54+.18*sin(orbit*485.))*step(.15,orbit)*step(orbit,.223);}
            through*=smoothstep(.102,.104,radius);
        }
        default: {
            let wind=vec2f(t*.018,0.)+.085*eye.xz;
            let shape=cloud(p*vec2f(3.,6.)+wind+n);
            let horizon=exp(-6.*abs(p.y));
            c=mix(vec3f(.055,.107,.22),tint,horizon)*(.39+.61*shape);
            if k==38 {
                c+=tint*(.69*exp(-6.*r)+(1.-smoothstep(.048,.052,r)))+vec3f(.9,.46,.39)*smoothstep(.5,.68,shape)*horizon;
            } else {c=tint*(.04+shape*shape)*(.3+.59*n)+tint*.38*exp(-19.*abs(shape-.64));}
        }
    }
    let veil=cloud(q*4.5+.09*eye.xz);
    return distant(c+tint*u.b.y*veil*.083,through);
}

/// Anneaux et matières translucides traversés dans l'ordre des plans de la caméra.
fn abstractScene(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y*.21;
    let q=ray.xy/ray.z;
    let v=q+.095*eye.xz;
    let r=length(q);
    var c=tint*(.015+.054*u.b.y);
    var through=.91;
    if k==44||k==45||k==46||k==47||k==49||k==51 {
        let n=cloud(v*3.1+u.fx.w);
        let folds=sin(9.*v.x+4.*n+t)+.43*sin(14.*v.x-3.*v.y+t);
        let strand=v.y+.11*folds-.21*v.x;
        if k==44||k==46 {
            let shine=.5+.5*cos(17.*strand+1.6*n);
            c=tint*(.065+.18*shine+.55*pow(shine,8.))*(.94+.06*sin(396.*strand)*(1.-smoothstep(.001,.006,footprint(1.))));
            if k==46 {c=tint*(.62+.23*shine+.15*exp(-9.*abs(strand)));}
        } else if k==49 {
            let drape=.5+.5*sin(37.*v.x+4.*folds+5.*n);
            c+=tint*(.2*drape+.43*pow(drape,8.)+.16*noise(vec2f(v.x*267.,t)))*exp(2.*q.y);
        } else {
            let vein=cloud(v*5.2+n*2.7+t*.18)+.017*noise(v*75.);
            if k==45 {
                let gold=.5+.5*sin(21.*vein+folds);
                c+=tint*(gold*gold*.64+.12)+vec3f(.67,.54,.31)*pow(gold,12.);
            } else if k==47 {
                let line=abs(vein-.5);
                c+=vec3f(.047*n)+tint*(.44*exp(-138.*line)+.22*exp(-66.*abs(n-.38)));
            } else {
                let ink=smoothstep(.35,.68,vein)*smoothstep(.15,.55,n);
                c+=mix(vec3f(.63,.78,.85),tint*.21,ink)+tint*.39*exp(-37.*abs(vein-.47));
            }
        }
        through=.72;
    } else {
        for(var i=8;i>=0;i--){
            let layer=floor(eye.z/1.94)+f32(i)+1.;
            let d=(layer*1.94-eye.z)/ray.z;
            let p=eye.xy+ray.xy*d-vec2f(0.,1.46);
            let seed=hash(vec2f(layer,22.));
            let fade=smoothstep(.23,1.4,d)*(1.-smoothstep(10.,17.,d));
            let angle=seed*6.28+.15*t;
            let m=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
            var a=m*p;
            var glow=0.;
            if k==41||k==52 {
                let cells=a*select(3.2,.73,k==52)+vec2f(.0,t);
                let radius=length(fract(cells)-.39-.22*vec2f(hash(cells),hash(cells+37.)));
                let s=hash(cells+layer*18.);
                let size=select(.023+d*.0017+min(.009,footprint(d)*.46),.19*s,k==52);
                glow=step(.73,s)*(.74*exp(-radius*radius/max(.0001,size*size))+.09*exp(-12.*radius));
            } else if k==43 {
                let tile=abs(fract(a*.53)-.5);
                let edge=max(tile.x,tile.y)-.36;
                let opacity=step(edge,.0)*.19*step(.59,hash(a*.53+layer*7.));
                glow=(exp(-92.*abs(edge))*.51+opacity*(.23+tile.y))*step(.59,hash(a*.53+layer*7.));
                through*=1.-opacity*fade;
            } else if k==48 {
                glow=ornament(a*.35)*.24*exp(-.094*d);
            } else {
                if k==50 {a+=vec2f(1.7*seed+.3,.0);}
                let ring=abs(length(a)-select(2.07,.42+seed,k==50));
                glow=exp(-48.*ring)+.24*exp(-6.*ring);
                if k==42 {glow*=.42+.58*pow(abs(cos(atan2(a.y,a.x+.00001)*8.)),3.);}
            }
            c+=fade*glow*select(1.,1.62,k==41)*mix(tint,vec3f(1.),.24*seed);
        }
        if k==52 {c+=mix(tint,vec3f(.52,.48,.96),smoothstep(-.25,.25,q.y))*.46;}
    }
    return vec4f(c*select(1.,.51,u.fx.x==2.)*(.92+.19*r),through);
}

/// Plans d'eau, verre ruisselant, brume et coupes rocheuses.
fn lagoon(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let q=ray.xy/ray.z;
    let v=q+.07*eye.xz;
    if k==53 {
        let lights=v*vec2f(9.,6.)+.28*noise(v*6.);
        let focus=vec2f(hash(lights-17.),hash(lights+19.));
        let bokeh=1.-smoothstep(.14,.37,length(fract(lights)-.35-.3*focus));
        let color=mix(tint,vec3f(1.,.52,.23),hash(lights));
        var pane=distant(vec3f(.014,.025,.06)+color*bokeh*hash(lights+74.)*.63,.86);
        for(var i=1;i<=3;i++){
            let f=f32(i);
            let grid=v*vec2f(18.,9.)*f+vec2f(f,t*f*.11);
            let p=fract(grid)-.31-.38*vec2f(hash(grid+8.),hash(grid-7.));
            let r=length(p*vec2f(1.,1.43));
            let drop=step(.51,hash(grid))*(1.-smoothstep(.19,.24,r));
            pane+=vec4f(tint*drop*(.05+.12*exp(-41.*abs(r-.19))+.87*exp(-19.*length(p+vec2f(.04,.09)))),-.18*drop);
        }
        return pane;
    }
    if k==54||k==55 {
        let s=reflectedSky(eye,ray);
        let sun=length(s-vec2f(.19,.139)+.012*eye.xy);
        let horizon=exp(-6.*s.y);
        let hue=select(vec3f(.052,.13,.24),vec3f(.17,.043,.19),k==55);
        var sky=mix(hue,tint,horizon)*(.76+.31*cloud(s*5.+eye.xz*.06));
        sky+=vec3f(1.,.87,.65)*(.51*exp(-7.*sun)+(1.-smoothstep(-.002,.002,sun-select(.033,.071,k==55))));
        if k==54 {
            for(var i=1;i<=4;i++){
                let f=f32(i);
                let ridge=cloud(vec2f(s.x*6.+eye.x*f*.17,f*16.+u.fx.w));
                let h=ridge*(abs(s.x)*.69+.14)/f;
                sky=mix(sky,tint*(.027+.32/f),1.-smoothstep(h,h+.004,s.y));
            }
        }
        if q.y<0. {
            let at=eye.xz+ray.xz*eye.y/max(.0001,-ray.y);
            let ripple=noise(at*vec2f(.86,15.)+t*.41);
            let path=exp(-20.*abs(s.x-.19+.012*eye.x));
            let glint=path*smoothstep(.57,.84,ripple);
            return vec4f((sky*(.79+.21*ripple)+vec3f(glint))*u.b.w+tint*.046,0.);
        }
        return distant(sky,.84);
    }
    var room=distant(tint*(.28+u.b.y*.43+.51*exp(-5.*length(q))),.8);
    for(var i=6;i>=0;i--){
        let layer=floor(eye.z/3.6)+1.+f32(i);
        let d=(3.6*layer-eye.z)/ray.z;
        let p=eye.xy+ray.xy*d;
        let fade=smoothstep(.3,2.1,d)*(1.-smoothstep(15.,25.,d));
        let n=cloud(p*.57+layer);
        var mask=0.;
        var color=tint*(.16+.38*n);
        if k==56 {
            let tile=fract(p.x*.62+layer*.73);
            let tip=1.-abs(tile-.5)*2.;
            let h=tip*(.4+3.3*hash(vec2f(p.x*.62+layer*.73,layer)))*smoothstep(.78,2.,abs(p.x));
            mask=.68*(1.-smoothstep(h,h+.03,p.y+.13*(n-.5)));
            color=tint*(.08+.31*n+step(tile,.5)*.23)+vec3f(.48)*exp(-23.*abs(p.y-h));
        } else if k==57 {
            mask=.43*smoothstep(.24,.76,cloud(p*.34+vec2f(t*.055,layer)));
            color=tint*(.17+.53*n);
        } else if k==58 {
            let portal=length((p-vec2f(0.,1.6))*vec2f(.81,1.))-.97-1.6*n;
            mask=smoothstep(-.026,.026,portal);
            color=tint*(.023+.18*n*n+.41*exp(-6.*abs(portal)));
        } else {
            let x=fract(p.x*.17+layer*.39)-.5;
            let h=p.y-1.-2.7*sin(layer*47.)-.77*hash(vec2f(layer,p.x*.17+layer*.39));
            let cliff=abs(x)*9.1-1.14-.78*min(h,0.)-.91*n-.32*noise(p*8.);
            mask=1.-smoothstep(.0,.052,max(cliff,h-.39*n));
            color=mix(vec3f(.071,.064,.076)+tint*.21*n,tint*(.23+.62*n),smoothstep(-.06,.12,h));
        }
        room=mix(room,vec4f(color,0.),mask*fade*exp(-d*u.b.y*.14));
    }
    return room;
}

/// Papier découpé, reliures et pages enluminées sans inscription.
fn paper(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let dark=vec3f(.041,.024,.016);
    var room=distant(dark+tint*(.11+.28*exp(-5.*length(q))),.9);
    for(var i=8;i>=0;i--){
        let layer=floor(eye.z/2.5)+f32(i)+1.;
        let d=(layer*2.5-eye.z)/ray.z;
        let p=eye.xy+ray.xy*d;
        let seed=hash(vec2f(layer,27.));
        let fade=smoothstep(.35,2.4,d)*(1.-smoothstep(14.,22.,d));
        let edge=.003+footprint(d);
        var mask=0.;
        var color=tint;
        if k==64 {
            let ridge=sin(.91*p.x+layer)*.64+.53*noise(vec2f(p.x,layer));
            let h=p.y-ridge-1.+.27*cos(layer)+.017*noise(p*32.);
            mask=1.-smoothstep(-edge,edge,h);
            color=tint*(.25+.51*seed+.24*exp(-32.*abs(h)));
        } else if k==62 {
            let v=p-vec2f(0.,1.46);
            let r=length(v);
            let a=atan2(v.y,v.x+.00001)*14./6.283185+seed;
            let x=abs(fract(a)-.5);
            let book=hash(vec2f(a,layer));
            let side=abs(r-2.31-.23*book);
            mask=(1.-smoothstep(.42,.46,x))*(1.-smoothstep(.57,.59,side));
            let band=step(abs(side-.44),.023)+ornament(vec2f(x,r)*3.)*.28;
            color=mix(vec3f(.079,.2,.17),tint,book)*(.48-.27*x)+tint*band;
        } else {
            let loose=k==60;
            let theta=select((seed-.5)*.24,seed*6.28+.28*u.fx.y,loose);
            let m=mat2x2f(cos(theta),sin(theta),-sin(theta),cos(theta));
            let pos=p-vec2f(0.,1.46);
            var v=m*pos;
            if loose {
                let cell=pos/3.3+seed;
                v=m*((fract(cell)-.5)*3.3);
                v.x+=.39*(hash(cell)-.5);
                v.x*=1.51+.46*sin(u.fx.y*.64+layer);
                v.y+=.08*sin(v.x*6.+layer);
            }
            let size=select(vec2f(2.84,1.81),vec2f(.49,.61),loose);
            let box=abs(v)/size;
            let border=max(box.x,box.y);
            let decor=ornament(v*select(2.2,4.2,loose));
            let trim=step(abs(border-.76),.066)*decor+step(abs(abs(border-.76)-.086),.012);
            let ink=vec3f(.12,.06,.025);
            color=tint*(.56+.21*noise(v*19.)-.18*box.x+.12*sin(5.*v.x+layer))+.16*ink;
            color=mix(color,ink,trim*.84);
            if k==63 {color=vec3f(.016,.047,.067)+tint*(trim+.27*decor)*(.69+.46*noise(v*13.));}
            mask=1.-smoothstep(1.-edge,1.+edge,border);
            if !loose {mask*=smoothstep(.52,.56,border);}
            else {mask*=smoothstep(.91,1.73,length(pos-v));}
        }
        room=mix(room,vec4f(color*exp(-u.b.y*.16*d),0.),mask*fade);
    }
    return room;
}

/// Vue unique de l'environnement avant les effets d'écran et les glyphes.
fn world(uv:vec2f)->vec4f {
    if u.fx.z==0. {return vec4f(0.,0.,0.,1.);}
    let a=u.a.x;
    let yaw=.145*sin(a);
    let eye=vec3f(1.36*sin(a),1.46+u.b.x+.08*sin(a*1.8),u.a.y+.86*(1.-cos(a)));
    let q=(uv-.5)*vec2f(1.,-u.rect.w/u.rect.z)/u.a.w;
    let ray=vec3f(q.x*cos(yaw)+sin(yaw),q.y-.035,cos(yaw)-q.x*sin(yaw));
    var room=vec4f(0.);
    switch i32(u.fx.z) {
        case 3: {
            let halo=exp(-5.*length(q+vec2f(.055*eye.x,.014*sin(eye.z))-vec2f(.09,.26)))*(.69+.54*cloud(q*4.+u.fx.w));
            room=vec4f((vec3f(.004,.006,.014)+u.tint.rgb*.14*halo)*(.6+u.b.y),.85-.44*u.b.y);
        }
        case 4: {
            let sky=galaxy(ray.xy+.009*eye.xy);
            room=vec4f(sky, .92-.35*u.b.y-.25*sky.b);
        }
        case 5: {room=horizon(eye,ray,false);}
        case 6: {room=crystals(eye,ray);}
        case 7: {
            let beam=ray.x+.14*ray.y+.015*eye.x;
            let caustic=cloud(vec2f(beam*14.,u.fx.y*.18+eye.z*.14));
            let waterLight=vec3f(.003,.042,.085)+u.tint.rgb*(.18+.85*caustic*caustic)*exp(3.9*(ray.y-.15))*(.74+.48*noise(vec2f(beam*47.,ray.y)));
            room=vec4f(waterLight,clamp(.65+.37*ray.y-.36*u.b.y,.12,.87));
        }
        case 8: {room=library(eye,ray);}
        case 9: {room=horizon(eye,ray,true);}
        case 11: {
            let wall=smoothstep(-.29,-.18,ray.y+u.b.x*.14);
            room=vec4f(studio(eye,ray)*select(1.,1.-.8*wall,u.fx.x==2.),wall*.9);
        }
        case 2, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21: {room=arcade(eye,ray,i32(u.fx.z));}
        case 22, 23, 24, 25, 26, 27, 28, 29, 30, 31: {room=natureScene(eye,ray,i32(u.fx.z));}
        case 32, 33, 34, 35, 36, 37, 38, 39, 40: {room=cosmos(eye,ray,i32(u.fx.z));}
        case 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52: {room=abstractScene(eye,ray,i32(u.fx.z));}
        case 53, 54, 55, 56, 57, 58, 59: {room=lagoon(eye,ray,i32(u.fx.z));}
        case 60, 61, 62, 63, 64: {room=paper(eye,ray,i32(u.fx.z));}
        default: {}
    }
    var c=room.rgb;
    if u.b.z>0. {c+=motes(eye,ray)*u.tint.rgb;}
    // Assombrissement progressif de la zone de lecture et compression des hautes lumières.
    let center=q*vec2f(1.7,3.8);
    let veil=1.-.5*exp(-2.2*dot(center,center));
    let radiance=max(vec3f(0.),c*veil*u.tint.a*(1.-.6*dot(uv-.5,uv-.5)));
    let peak=max(radiance.r,max(radiance.g,radiance.b));
    let shoulder=max(0.,peak-.76);
    return vec4f(radiance*(1.-shoulder*shoulder/((.24+shoulder)*max(.76,peak))),saturate(room.w));
}

/// Les bords de la composition proviennent uniquement de la texture des médias.
fn cameraSample(p:vec2f,edge:f32,soft:f32,depthBlur:f32,front:bool)->vec4f {
    let outside=any(p<vec2f(0.))||any(p>vec2f(1.));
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


@fragment fn fs(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let original=textureLoad(source,vec2i(pos.xy),0);
    let uv=(pos.xy-u.rect.xy)/u.rect.zw;
    if any(uv<vec2f(0.)) || any(uv>vec2f(1.)) || any(pos.xy<u.clip.xy) || any(pos.xy>=u.clip.zw) {return original;}
    if u.mode.x==2. {
        let q=(uv-.5)*vec2f(1.,-u.rect.w/u.rect.z);
        let at=q*11.+vec2f(2.7*sin(u.a.x),u.a.y*.8+u.fx.y*.18);
        let r=length(fract(at)-.5);
        let glow=step(1.-u.b.z*.45,hash(at))*exp(-170.*r*r)*smoothstep(.06,.3,length(q));
        return vec4f(original.rgb+glow*.21*u.tint.rgb*u.options.z,original.a);
    }
    if any(u.camera.xy!=vec2f(0.)) {
        let a=u.camera.x;
        let b=u.camera.y;
        let p=mat2x2f(a,-b,b,a)*(uv*u.size.xy-u.camera.zw)/dot(u.camera.xy,u.camera.xy)/u.size.xy;
        if u.mode.x==0. {return cameraSample(p,u.mode.z,u.mode.w,0.,u.mode.y==1.);}
        let room=world(p);
        if u.fx.x==0. {return vec4f(room.rgb,1.);}
        if u.fx.x==1. {
            let video=cameraSample(p,u.mode.z,u.mode.w,0.,false).rgb;
            let screen=1.-(1.-video)*(1.-room.rgb);
            return vec4f(mix(video,select(room.rgb,screen,u.mode.y==1.),u.options.z),1.);
        }
        if u.fx.z!=0. && room.w<=0. {return vec4f(room.rgb,1.);}
        var v=(p-u.platePose.zw/u.size.xy)/u.platePose.x;
        if u.fx.z==6. || u.fx.z==43. || u.fx.z==56. {
            // Le déplacement de l'image dépend de l'épaisseur des facettes traversées.
            v+=vec2f(.031*sign(p.x-.5),-.012)*(1.-room.w);
        }
        let outside=any(p<vec2f(0.))||any(p>vec2f(1.));
        let video=cameraSample(v,select(u.media.x,u.mode.z,outside),select(u.media.y,u.mode.w,outside),u.media.z,false).rgb*u.media.w;
        if u.fx.z==0. {return vec4f(video,1.);}
        var transmission=vec3f(room.w);
        if u.fx.z==6. {transmission*=1.-.36*u.b.y;}
        if u.fx.z==7. {transmission*=vec3f(.45,.87,1.);}
        return vec4f(room.rgb+video*transmission,1.);
    }

    // Le code négatif est réservé au flou de la fenêtre, hors catalogue du projet.
    if u.fx.x<0. {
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
