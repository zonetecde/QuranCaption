// Écran en coordonnées du projet. Les huit réglages sont ordonnés par le catalogue TypeScript.
struct Params {
    rect: vec4f, clip: vec4f, size: vec4f, fx: vec4f,
    tint: vec4f, a: vec4f, b: vec4f, options: vec4f, camera: vec4f, media:vec4f, platePose:vec4f, mode:vec4f
}
@group(0) @binding(0) var<uniform> u: Params;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linear_filter: sampler;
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

/// Intersection des rayons avec le dallage, ses reflets et les travées successives.
// RGB contient la lumière du décor, W la fraction du fond encore visible.
fn hall(eye:vec3f,ray:vec3f)->vec4f {
    let integrated=u.fx.x==2.;
    var transmission=1.;
    let gold=u.tint.rgb;
    let floorD=eye.y/max(-ray.y,.0001);
    let floorP=eye.xz+floorD*ray.xz;
    let fog=vec3f(.085,.062,.057)+gold*.095;
    var c=fog+gold*.19*exp(-8.*length(ray.xy));
    let sun=vec3f(1.0,.86,.55);
    if ray.y<0. {
        let grid=abs(fract(floorP*vec2f(.52,.38)+.5)-.5);
        let seam=1.-smoothstep(.002,.009+.0007*floorD,min(grid.x,grid.y));
        let inlay=abs(abs(floorP.x)-1.54);
        let trim=1.-smoothstep(.007,.018,abs(inlay-.045));
        let sheen=exp(-2.*abs(floorP.x))*.22;
        let marble=abs(noise(floorP*1.7)-.5);
        let floorColor=vec3f(.037,.034,.044)+gold*(.065+.06*marble+.14*seam+.5*trim+sheen);
        c=mix(floorColor,c,smoothstep(4.,28.,floorD));
        transmission=smoothstep(7.,11.,floorD);
    }
    if integrated {
        let haze=.36*u.b.y;
        c*=1.-transmission*(1.-haze);
        transmission*=1.-haze;
    }
    let spacing=3.4;
    let count=select(select(9,5,u.options.x>0.),3,integrated);
    for(var i=count;i>=0;i--){
        let z=(floor(eye.z/spacing)+f32(i)+1.)*spacing;
        let d=(z-eye.z)/ray.z;
        let p=eye.xy+ray.xy*d;
        let reflected=p.y<0.;
        let y=abs(p.y);
        let x=abs(fract(p.x/5.+.5)-.5)*5.;
        let cap=.22*exp(-15.*abs(y-2.37))+.17*exp(-11.*abs(y-.15));
        let arch=select(length(vec2f(x+.44,max(0.,y-2.48)))-2.57,
        length(vec2f(x+.96,max(0.,y-1.94)))-3.08,u.fx.z==10.)+cap;
        let shaft=y<2.48;
        let edge=select(.005,.05,reflected)+.001*d;
        // À la limite du fond, refermer la section de pierre plutôt que la rendre translucide.
        let cutoff=select(0.,smoothstep(8.,11.,d),integrated);
        let mask=smoothstep(-edge,edge,arch-cutoff*(max(arch,0.)+.55));
        let flutes=.12+.08*cos(x*98.);
        let glint=pow(.5+.5*cos((x-2.28)*12.),9.);
        let rim=exp(-23.*abs(arch-.055))+exp(-50.*abs(arch-.18));
        let relief=select(.03+.06*pow(abs(cos(atan2(y-2.48,x+.44)*37.)),6.),flutes+.46*glint,shaft);
        let bands=select(0.,.36*pow(abs(cos(y*48.)),4.),abs(y-2.38)<.17||y<.32);
        var stone=vec3f(.04,.023,.02)+gold*(relief+bands+rim*.88);
        if u.fx.z==10. {
            let tile=abs(fract(vec2f(x+y,x-y)*3.)-.5);
            let line=1.-smoothstep(.01,.045,abs(max(tile.x,tile.y)-.35));
            stone=gold*(.18+.28*line)+vec3f(.7,.61,.41)*(rim+.24*bands);
            if y>3.9 {continue;}
        }
        let lamp=length(vec2f(x-1.94,y-2.16));
        let glow=.13/(.07+lamp*3.4)+.94*exp(-26.*lamp);
        let chain=(1.-smoothstep(.005,.013,abs(x-1.94)))*step(2.16,y);
        stone=mix(stone,fog,1.-exp(-d*u.b.y*.16));
        // La vidéo ferme la dernière travée. La brume modifie la pierre, jamais sa couverture.
        let vis=smoothstep(.05,.4,d)*select(exp(-d*.034),1.,integrated);
        let opacity=select(1.,u.b.w*exp(-y*.54),reflected);
        let cover=vis*opacity*mask;
        c=mix(c,stone,cover);
        transmission*=1.-cover;
        c+=vis*(1.-cutoff)*opacity*(sun*glow+gold*chain*.36+gold*.08*exp(-7.*abs(arch)));
    }
    return vec4f(c,transmission);
}

/// Ciel étoilé et nébuleuse lointaine dans la direction du regard.
fn galaxy(q:vec2f)->vec3f {
    let n=cloud(q*4.+u.fx.w);
    let nebula=exp(-6.*abs(q.y-.36*q.x+.21*n-.09));
    let p=q*114.;
    let star=step(.963,hash(p))*exp(-58.*dot(fract(p)-.5,fract(p)-.5));
    return vec3f(.009,.014,.042)+nebula*n*n*mix(vec3f(.3,.18,.65),u.tint.rgb,n)+vec3f(star);
}

/// Horizon et plans étagés dans un paysage ouvert.
fn horizon(eye:vec3f,ray:vec3f,desert:bool)->vec4f {
    let q=ray.xy/ray.z;
    let sun=length(q-vec2f(.28,.155));
    var c=select(mix(vec3f(.54,.62,.75),vec3f(.062,.16,.33),smoothstep(-.16,.33,q.y)),galaxy(q)*.6,desert);
    var transmission=.90-.36*u.b.y;
    if u.fx.x==2. {c*=1.-transmission;}
    c+=u.tint.rgb*(.25*exp(-5.*sun)+1.-smoothstep(.032,.034,sun));
    for(var i=4;i>=0;i--){
        let d=f32(i);
        let depth=4.+5.*d;
        let p=q+vec2f(eye.x,eye.y-.5)/(depth+1.)+vec2f(d*7.,-.03*eye.z/(depth+1.));
        let n=cloud(vec2f(p.x*3.+u.fx.w,d*7.+p.y*2.7));
        let ridge=q.y+.23-.036*d+u.b.x*.13;
        if desert {
            let dune=ridge+.084*sin(p.x*6.+d*23.)+.04*n;
            let shade=(.075+.05*d+.07*cos(p.x*6.+d*23.))*(.8+.2*n);
            transmission*=smoothstep(-.003,0.,dune);
            c=mix(c,u.tint.rgb*shade+vec3f(.035,.025,.048)+.28*u.tint.rgb*exp(-87.*abs(dune)),1.-smoothstep(-.003,0.,dune));
        } else {
            let cover=.32*n-ridge-.087;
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
        let weight=reflection*smoothstep(.25,1.3,d)*exp(-d*.065);
        let facet=select(.13,.36,x>0.)+exp(-85.*abs(x))*.6;
        let cover=weight*.6*(1.-smoothstep(-.01,.01,shape));
        transmission*=1.-cover;
        c=mix(c,u.tint.rgb*facet,cover);
        c+=u.tint.rgb*exp(-42.*abs(shape))*weight;
    }
    return vec4f(c,transmission);
}

/// Courbe continue entre le sol et le mur du cyclorama.
fn studio(eye:vec3f,ray:vec3f)->vec3f {
    let q=ray.xy/ray.z+vec2f(.06*eye.x,u.b.x*.14);
    let shadow=exp(-length(vec2f(q.x*4.,(q.y+.21)*36.)));
    let c=.38+.25*smoothstep(-.17,.23,q.y)-.17*length(q)+.13*exp(-6.*abs(q.y+.3));
    return u.tint.rgb*(c-.22*shadow);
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
        case 2: {room=hall(eye,ray);}
        case 3: {
            let halo=exp(-5.*length(q+vec2f(.055*eye.x,.014*sin(eye.z))-vec2f(.09,.26)));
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
            let waterLight=vec3f(.003,.042,.085)+u.tint.rgb*(.18+.85*caustic*caustic)*exp(3.9*(ray.y-.15));
            room=vec4f(waterLight,clamp(.65+.37*ray.y-.36*u.b.y,.12,.87));
        }
        case 8: {room=library(eye,ray);}
        case 9: {room=horizon(eye,ray,true);}
        case 10: {room=hall(eye,ray)+vec4f(vec3f(.04,.13,.21)*smoothstep(.0,.3,ray.y),0.);}
        case 11: {
            let wall=smoothstep(-.29,-.18,ray.y+u.b.x*.14);
            room=vec4f(studio(eye,ray)*select(1.,1.-.8*wall,u.fx.x==2.),wall*.9);
        }
        default: {}
    }
    var c=room.rgb;
    if u.b.z>0. {c+=motes(eye,ray)*u.tint.rgb;}
    let veil=.35+.65*smoothstep(.035,.38,length(q*vec2f(.74,1.35)));
    return vec4f(c*veil*u.tint.a*(1.-.39*dot(uv-.5,uv-.5)),saturate(room.w));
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
        if u.fx.z==6. {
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
