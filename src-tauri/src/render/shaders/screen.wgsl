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
    let scale=select(38.,10.,moving)/(.53+1.23*a.y);
    var grid=p*scale;
    let col=hash(vec2f(grid.x,39));
    let clock=t*(.15+.23*col)+col*8.;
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
    let radius=(.043+.185*key*key)*(.35+.65*life);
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
    n.y*=select(.96,.78,moving);
    n.x*=1.+b.y*(.19*n.y+.055*sin(n.y*7.+key*8.));
    let wet=(1.-smoothstep(.82,1.,length(n)))*visible;
    return vec4f(clamp(n,vec2f(-1.),vec2f(1.))*wet,wet,trail*visible);
}

/// Deux échelles de condensation et une réfraction plus forte au pourtour de chaque lentille.
fn glass(uv:vec2f,p:vec2f,aspect:vec2f,t:f32,base:vec3f)->vec3f {
    let fall=water(p,t,true);
    let small=water(p+17.,t,false)*(1.-fall.w);
    let drop=small*(1.-fall.z)+fall;
    let wet=drop.z;
    let n=drop.xy;
    let r2=dot(n,n);
    let mist=(1.-max(wet,fall.w))*(.62+.38*noise(p*6.+1.8));
    let blur=u.b.x*mist*.011/aspect;
    let shift=-n*u.a.z*(.06+.094*fall.z)*(.68+.59*r2)/aspect;
    var c=sample_at(uv+shift,base);
    if u.b.x>0. {
        c=(c*2.+sample_at(uv+shift+blur,base)+sample_at(uv+shift-blur,base)
          +sample_at(uv+shift+vec2f(-blur.x,blur.y),base)+sample_at(uv+shift+vec2f(blur.x,-blur.y),base))/6.;
    }
    let frost=.79+.21*hash(p*370.);
    c=mix(c,u.tint.rgb,.26*u.b.w*mist*frost);
    let sun=n+vec2f(.28,.48);
    let glint=exp2(-49.*dot(sun,sun));
    let edge=smoothstep(.22,.91,r2);
    let rim=(1.-smoothstep(.0,.17,abs(r2-.57)))*max(0.,n.y);
    let light=glint+rim*.88+edge*max(0.,n.y)*.52+.08*(1.-n.y);
    return c*(1.-wet*(.13+edge*.64))+wet*u.tint.rgb*u.b.z*light;
}

/// Feuille courbée autour de la nervure, vue sur sa face ou sur sa tranche.
fn autumn(d:vec2f, size:f32, phase:f32, hue:f32, z:f32)->vec3f {
    let a=phase*(.24+u.a.w*1.78)+hue*6.;
    let turn=cos(a*1.41+hue*12.);
    var p=mat2x2f(cos(a),sin(a),-sin(a),cos(a))*d/size;
    if abs(p.y)>1.3 {return vec3f(0.);}
    p.x=(p.x+.18*(p.y*p.y-.4)*sin(a))/(.12+.39*abs(turn));
    let x=abs(p.x);
    let veins=abs(fract((p.y+.52*x)*4.5)-.5);
    let w=(1.-p.y*p.y)*(.96+.29*p.y)*(.9+.28*veins);
    let blur=.07+.14*z;
    let blade=1.-smoothstep(-blur,blur,x-w);
    let stem=(1.-smoothstep(.01,.08,x))*(1.-smoothstep(.2,.35,abs(p.y-.91)));
    let shade=.74+.19*turn+.22*smoothstep(-.05,.05,p.x)+.21*stem;
    let rib=.26*(1.-smoothstep(.0,.11,x))+.13*(1.-smoothstep(.0,.12,veins));
    let dye=mix(vec3f(1.,.32,.13),vec3f(1.15,1.42,.65),hue);
    return u.tint.rgb*dye*(shade+rib)*max(blade,stem*.69);
}

/// Plans décalés et vitesses étagées. L'empreinte reste dans sa cellule pendant le balancement.
fn particles(p:vec2f,t:f32,k:i32,aspect:vec2f)->vec3f {
    let a=u.a;
    let b=u.b;
    let px=1./min(u.rect.z,u.rect.w);
    var sum=vec3f(0.);
    for(var i=0;i<3;i++){
        let z=f32(i)*.5;
        let speed=.39+1.29*z*z;
        var q=p;
        var scale=17.-z*9.;
        var wind=a.z;
        var flutter=a.w;
        var count=.67*a.x;
        switch k {
            case 0: {
                let angle=(a.w-.5)*2.6+.028*z*sin(.83*t+z);
                q=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle))*q;
                q.y-=t*(.68+z*b.x*1.28);
                q.x*=2.6;
                scale=12.-z*6.;
                count=a.x*.97;
            }
            case 2: {q.y-=t*.091*speed; flutter=b.y; count=a.x*.92;}
            case 4: {
                let angle=(b.y-.5)*6.283;
                q+=vec2f(sin(angle),cos(angle))*t*.026*speed;
                wind=b.w; flutter=b.x;
            }
            case 5: {scale=23.-z*14.;wind=.5;flutter=0.;}
            case 7: {scale=6.7-z*3.8;q.y+=t*.039*speed;wind=b.y;flutter=.36;}
            case 12: {scale=10.-z*5.;wind=.5;q.y+=t*.023*speed;}
            case 14: {scale=10.4-z*6.2;q.y-=t*.113*speed;flutter=b.y;}
            default: {q.y+=t*.151*speed;flutter=b.x;}
        }
        if k!=0 && k!=5 {
            q.x-=t*speed*(wind-.5)*select(.14,.28,k==14);
            q.x+=flutter*(.013+.022*z)*sin(q.y*7.+t*.84+z*13.);
        }
        q=q*scale+z*107.;
        // Décaler les rangées pour éviter que les particules se suivent en colonnes.
        q.x+=hash(vec2f(q.y,37.));
        let id=cellKey(q);
        let key=cellValue(id);
        if key>count {continue;}
        let rnd=cellValue(id+73u);
        let hue=cellValue(id+5689u);
        let phase=rnd*63.+t*(.71+key*2.7);
        let pulse=.5+.5*sin(phase);
        var d=fract(q)-.5;
        let fade=1.-smoothstep(.415,.5,max(abs(d.x),abs(d.y)));
        var spread=.56;
        if k==7 {spread=.26;}
        if k==14 || k==12 {spread=.34;}
        d+=(vec2f(rnd,hue)-.5)*spread;
        if k==0 {d.y*=.68;}
        if k!=0 && k!=5 {
            d+=select(.095,.15,k==12)*flutter*vec2f(sin(phase),cos(phase*1.31));
        }
        let r2=dot(d,d);
        let pixel=px*scale;
        let size=select(a.y,mix(a.y*.45,a.z,z),k==4);
        let rad=(.009+.06*size)*(.43+hue)*(.65+.85*z);
        var v=0.;
        var color=u.tint.rgb;
        switch k {
            case 0: {
                let h=(.022+a.z*.215)*(.28+.72*rnd);
                let width=(.004+a.y*.029)*(.55+.79*hue)+b.y*.023*z;
                let blur=max(width,pixel*1.55);
                let line=d.x+.115*d.y*(hue-.5);
                let along=abs(d.y)/h;
                v=exp2(-2.2*line*line/(blur*blur))*(1.-smoothstep(.09,1.,along))*
                    (.41+.92*hue)*(.56+b.x*z)*width/blur*(.62+.49*pulse);
            }
            case 2: {
                let size2=rad*(.6+a.w*z);
                let focus=abs(hue-.38)+z*z;
                let blur=.25+b.x*focus;
                let radius=max(pixel*.6,size2*(1.+blur));
                // Une petite zone nette au centre, des flocons diffus près de l'objectif.
                let spin=vec2f(cos(phase),sin(phase));
                let along=dot(d,spin);
                let dist=r2+.64*along*along+.13*abs(d.x*d.y);
                v=(1.-smoothstep(.04,1.,dist/(radius*radius)))*(.66+.62*rnd)/(1.+blur*.68);
                if dist<radius*radius && hue>.52 {
                    // Six branches pour les cristaux au point, fondues sur les plans flous.
                    let f=abs(vec2f(along,dot(d,vec2f(-spin.y,spin.x))))/radius;
                    let gap=min(f.y,abs(.866*f.x-.5*f.y));
                    v*=1.-smoothstep(.025,.19+pixel/radius,gap)*.72*(1.-b.x);
                }
            }
            case 5: {
                let w=max(pixel*.62,rad*.52);
                let r=sqrt(r2);
                let star=exp2(-min(abs(d.x),abs(d.y))*158.-r*24.)*smoothstep(.66,.97,hue);
                let twinkle=.56+.27*sin(phase)+.17*sin(phase*2.37+t);
                v=(exp2(-2.*r2/(w*w))+a.w*.55*exp2(-r*20.)+b.y*star)
                    *mix(1.,twinkle,a.z)*(.25+1.37*hue*hue)*(1.-smoothstep(.41*b.x,max(.001,b.x),p.y/aspect.y));
                color*=mix(vec3f(1.,.81,.61),vec3f(.72,.89,1.),rnd);
            }
            case 7: {
                // Diaphragme décentré, bords en œil de chat et liseré chromatique.
                let radius=(.041+.191*size)*(.54+hue*.52)*(.61+z*b.x*.76);
                let off=p/aspect-.5;
                let aperture=sqrt(r2+2.25*dot(d,off)*dot(d,off))/radius;
                let blur=.045+a.z*(.21+.53*rnd);
                let circle=1.-smoothstep(1.-blur,1.+blur,aperture);
                let rim=exp2(-abs(aperture-.89)*(.99/blur+10.));
                v=(.57*circle+a.w*.42*rim)*(.38+.81*rnd);
                color=mix(color,color.bgr,.78*rnd*rnd)*vec3f(1.+.22*rim,1.,1.-.26*rim);
            }
            case 12: {
                let life=.5+.5*sin(phase+1.3*sin(phase*1.75));
                let flash=pow(life,1.1+3.*b.x);
                let w=max(rad*.62,pixel);
                let halo=exp2(-sqrt(r2)*15.);
                v=(2.*exp2(-r2/(w*w))+a.z*halo*1.24)*(.11+flash*.98)
                   *smoothstep(.0,.4,p.y/aspect.y-(1.-b.y)*.65);
                color=mix(color*vec3f(.83,1.,.47),vec3f(1.,1.,.77),flash*.38);
            }
            case 14: {
                if r2>.116 {continue;}
                let length=(.055+.144*a.y)*(.66+.42*hue)*(.62+.92*b.x*z);
                sum+=autumn(d,length,phase,hue,z)*fade;
                continue;
            }
            case 17: {
                let w=max(pixel*.66,rad*.44);
                let trail=d.x+d.y*((wind-.5)*1.47+.62*sin(phase));
                let length=w*(1.+b.y*(1.+6.*rnd));
                let heat=(.22+.78*pulse)*(.53+.63*rnd);
                v=(2.25*exp2(-2.*(trail*trail/(w*w)+d.y*d.y/(length*length)))+
                    a.w*exp2(-sqrt(r2)*13.))*heat;
                color*=vec3f(1.24,.39+1.05*rnd,.25+1.57*pulse);
            }
            default: {
                let w=max(pixel*.65,rad*(.57+b.z*z*z*1.32));
                v=(exp2(-r2/(w*w))+a.w*.71*exp2(-sqrt(r2)*20.))*
                    (.24+.52*pulse+.26*rnd)/(1.+.8*b.z*z);
            }
        }
        sum+=color*v*fade;
    }
    return sum;
}

/// Grain d’émulsion, bruit de bande et usure de la copie. Le défilement suit l'horloge de l'effet.
fn analog(uv:vec2f,p:vec2f,t:f32,k:i32,base:vec3f)->vec3f {
    let a=u.a;
    let b=u.b;
    let frame=floor(t*24.);
    let id=cellKey(p*1080./(.61+a.x*2.35)+frame*83.);
    let grain=(cellValue(id)+cellValue(id+3187u)-1.)*.72;
    let y=uv.y*486.;
    let line=hash(vec2f(y,frame));
    let scan=.5+.5*cos(y*3.14159);
    let wave=sin(uv.y*13.-t*3.+u.fx.w);
    if k==9 {
        let rf=noise(vec2f(uv.y*43.-t*8.,frame))-.5;
        let bar=1.-smoothstep(.02,.16,abs(fract(uv.y-t*.27)-.5));
        return vec3f(.49+grain*(.62+1.18*a.y)-a.z*scan*.28+
            a.w*((line-.5)*.49+rf*.55+bar*.33)+.09*wave);
    }
    if k==10 {
        let band=1.-smoothstep(.0,.081,abs(fract(uv.y+t*.17)-.5));
        let error=noise(vec2f(y*.059,t*6.))-.5;
        let head=smoothstep(.95,.992,uv.y);
        let dx=a.y*(.003*wave+.004*error+.0016*(line-.5))+b.x*(band*.016+head*(line-.5)*.044);
        let pos=uv+vec2f(dx,0.);
        let split=vec2f(a.z*.008,0.);
        let c=sample_at(pos,base);
        let luma=vec3f(.299,.587,.114);
        let left=sample_at(pos+split,base);
        let right=sample_at(pos-split,base);
        // Le canal de couleur bave davantage que la luminance sur bande magnétique.
        let smeared=vec3f(left.r,c.g,right.b);
        let chroma=smeared-vec3f(dot(smeared,luma));
        let worn=vec3f(dot(c,luma))+mix(c-vec3f(dot(c,luma)),chroma,.76)*(1.-b.y*.56);
        return (worn*.91+.051)*(1.-scan*a.x*.31)+grain*a.w*.22+(band+head)*b.x*line*.34;
    }
    if k==11 {
        let clock=t*(.26+2.6*a.x)+.05;
        let burst=1.-smoothstep(.06+.55*a.y,.16+.55*a.y,fract(clock));
        if burst==0. {return base;}
        let tick=floor(clock*9.);
        let block=floor(uv.y*(110.-b.x*99.));
        let rand=hash(vec2f(block,tick));
        let packet=hash(vec2f(floor(uv.x*9.),block+tick*17.));
        let gate=smoothstep(.22,.65,mix(.68,rand,b.w));
        let damage=burst*gate;
        let dx=damage*((rand-.5)*.24*a.w+wave*.042*b.z);
        let pos=uv+vec2f(dx,0.);
        let split=vec2f(.032*a.z*damage,0.);
        var c=sample_at(pos,base);
        c.r=sample_at(pos+split,base).r;
        c.b=sample_at(pos-split,base).b;
        let tear=smoothstep(.69,.94,packet)*b.z*damage;
        let cells=vec2f(160.,90.);
        let tile=sample_at((floor(pos*cells)+.5)/cells,base);
        return mix(c,tile.gbr,tear)+grain*b.y*damage*.4;
    }
    let old=k==19;
    let scratches=select(a.w,a.y,old);
    let fleck=p*89.+frame*11.;
    let specks=step(1.-a.z*.023,hash(fleck))*exp2(-length(fract(fleck)-.5)*9.);
    let x=p.x*190.+floor(t*2.)*9.+sin(t*3.)*.52+.061*wave;
    let scratch=step(1.-scratches*.095,hash(vec2f(x,19)))*exp2(-abs(fract(x)-.5)*19.)*noise(vec2f(x*.12,y*.031+frame));
    if old {
        let weave=vec2f(hash(vec2f(frame,0)),hash(vec2f(frame,4)))-.5;
        let c=sample_at(uv+weave*b.x*.009,base);
        let luma=dot(c,vec3f(.299,.587,.114));
        let silver=smoothstep(-.14,1.04,luma);
        let tone=mix(c,vec3f(silver)*mix(u.tint.rgb,vec3f(1.),silver*.34),a.x)+.045*a.x;
        let flicker=(.094*wave+.131*(hash(vec2f(frame,16))-.5))*b.y;
        let aperture=1.-a.w*smoothstep(.028,.55,dot(uv-.5,uv-.5));
        return tone*aperture*(1.+flicker)+grain*.127+specks+scratch;
    }
    // Le grain argentique ressort surtout dans les tons intermédiaires.
    let response=.23+3.08*base*(1.-base);
    return base+grain*(.08+.36*a.y)*response+specks+scratch;
}

/// Voiles pliés superposés. Les brins les plus lumineux suivent le bord inférieur du rideau.
fn curtain(x:f32,y:f32,t:f32,dye:vec3f)->vec3f {
    let a=u.a;
    let fold=sin(x*2.7+t*.62);
    let s=x+fold*.36+.14*sin(x*5.7-t*.59);
    let hem=y+a.z*(.16*sin(s+t*.44)+.058*fold+.041*sin(s*4.2-t*.32));
    let up=-hem/(.04+a.y*.38);
    let thread=noise(vec2f((s+.34*hem)*(12.+a.w*58.),t*.64));
    let glow=exp2(-abs(up)*2.46)*smoothstep(-.089,.091,up);
    let plume=glow*(.38+.96*thread*thread)*(.76+.24*cos(x*3.2+t));
    let color=mix(dye,vec3f(.42,.27,.87),smoothstep(.15,.98,up));
    return color*plume+dye*.19*exp2(-12.*abs(up));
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
            // Les bancs traversent le premier plan plus vite que les nappes à l'horizon.
            let flow=(.5-b.y)*t;
            let at=p*vec2f(2.1,4.7)/(.34+a.y)+vec2f(flow*.39,-.034*t);
            let wind=noise(at*.74+vec2f(.049*t,31.))-.5;
            let q=at+vec2f(wind,-wind)*b.x*2.3;
            let near=cloud(q);
            let far=noise(at*.63+vec2f(.039*t-flow*.12,5.));
            let bank=uv.y-a.z+wind*.26;
            let height=smoothstep(-.39,.32,bank+near*.46);
            let mist=smoothstep(.31-a.x*.37,.91-a.x*.29,near)*height;
            return tint*mix(mist,far*smoothstep(-.48,.23,bank),a.w*.55);
        }
        case 6: {
            let delta=(uv-vec2f(a.x,a.y-.08))*aspect;
            let angle=atan2(delta.x,max(.001,delta.y));
            let beam=angle*(9.+b.x*53.)+sin(t*.38+seed)*b.y*3.;
            let bars=noise(vec2f(beam*.79,t*.19));
            let veil=noise(vec2f(beam*.17,t*.073));
            let rays=mix(bars,veil,.18+.69*b.z);
            let length=length(delta);
            let mist=.51+.88*noise(p*3.+vec2f(.048*t,.103*t));
            let cone=exp2(-angle*angle/(.041+a.z*a.z*1.72));
            let falloff=exp2(-length/(.08+a.w*.71))*smoothstep(-.02,.04,delta.y);
            let shafts=.054+1.94*rays*rays*(.68+.54*veil);
            return tint*cone*falloff*shafts*mist*(.95+.05*sin(t+seed));
        }
        case 8,9,10,11,19: {return analog(uv,p,t,k,base);}
        case 13: {
            let clock=t*(.14+a.x*.68)+.43;
            let key=hash(vec2f(clock,23));
            let dir=normalize(vec2f(2.*a.z-1.,.34+.16*key));
            let start=vec2f(.12+.76*key,hash(vec2f(clock,8))*b.y*.63)*aspect;
            let age=fract(clock);
            let at=p-start-dir*(age-.25);
            let d=abs(dot(at,vec2f(-dir.y,dir.x)));
            let x=dot(at,dir);
            let radius=.00034+a.w*.0021+.34/min(u.rect.z,u.rect.w);
            let trail=exp2(min(x,0.)/(.019+a.y*.124));
            let line=exp2(-d/radius)+b.x*.79*exp2(-d/(radius*4.));
            let core=exp2(-length(at)/(radius*1.72));
            let fire=vec3f(1.,.91,.73)*core*(1.+b.x*1.3);
            return (fire+tint*line*trail*(1.-smoothstep(0.,radius,x)))*
               smoothstep(.0,.14,age)*(1.-smoothstep(.5,.82,age));
        }
        case 15: {
            // Voile diffus, bord de pellicule brûlé et reflet secondaire décalé.
            let flow=t*.53+seed;
            let delta=(uv-a.xy)*aspect+vec2f(cos(flow),sin(t*.42)) * a.w*.27;
            let width=.088+a.z*.98;
            let angle=.26*sin(flow*.74);
            let q=vec2f(delta.x+angle*delta.y,delta.y)/width;
            let v=noise(q*.82+vec2f(.27*t,seed))-.5;
            let r=abs(q.x+.34*v);
            let hot=exp2(-r*r/(.007+.112*b.x))*exp2(-q.y*q.y*.46);
            let edge=exp2(-abs(q.x-.43-v*.29)*(.8+6.*(1.-b.x))-q.y*q.y*.65);
            let haze=exp2(-dot(q,q)*.86)*(.76+.53*v);
            let burn=mix(tint,vec3f(1.,.88,.53),.61);
            return (burn*hot*.81+tint*(haze+edge*.49)*vec3f(1.,.64,.46))*(.84+.16*sin(flow*1.7));
        }
        case 16: {
            let x=p.x*3.1+seed+t*b.x*.18;
            let y=uv.y-a.x;
            let back=curtain(x*1.31+2.,y+.095,t*.61,tint.brg);
            return curtain(x,y,t*.51,tint)*1.13+back*.56;
        }
        case 18: {
            let q=(p+vec2f((.5-b.x)*t*.28,t*.093))*vec2f(11.,25.)/(.35+a.z);
            let wave=noise(q);
            let shimmer=noise(q*2.4+t*.12+wave*.83);
            let amount=exp2(-abs(uv.y-a.x)*8.)*a.y*.046;
            let offset=vec2f((wave-.5)*.51,mix(wave,shimmer,a.w)-.5);
            return sample_at(uv+offset*amount/aspect,base);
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

/// Hauteur de la crête et face sous le vent, dans le repère du sable.
fn sandHeight(p:vec2f)->f32 {
    let v=.62*p.y+1.47*sin(p.x*.43+.19*p.y)+.41*sin(.61*p.x-.32*p.y);
    let wave=sin(v+.43*cos(v));
    return (.63*wave+.33*sin(.41*p.x+.28*p.y)+.23*noise(p*.82+wave))*smoothstep(0.,6.,abs(p.x))+.38*wave-.11;
}

/// Recherche la première dune traversée, puis éclaire la normale du sable et ses rides.
fn desertNight(eye:vec3f,ray:vec3f)->vec4f {
    let q=ray.xy/ray.z;
    let sun=length(q-vec2f(.28,.155)+.011*eye.xy);
    let tint=u.tint.rgb;
    let dusk=exp(-6.*abs(q.y+.04));
    var sky=distant(galaxy(q)*vec3f(.71,.81,1.26)+vec3f(.42,.14,.071)*dusk,.90);
    sky+=vec4f(tint*(.27*exp(-5.*sun)+1.-smoothstep(.032,.034,sun))+
        vec3f(.78,.51,.21)*exp(-14.*sun),0.);
    let horizon=smoothstep(-.075,.026,q.y);
    let farSand=mix(vec3f(.125,.054,.084),tint*.34,.5+.36*sin(17.*q.x));
    sky=mix(vec4f(farSand,0.),sky,horizon);
    var d=0.;
    let limit=select(60,40,u.options.x>0.);
    for(var i=0;i<limit;i++){
        let p=eye+ray*d;
        let h=p.y-sandHeight(p.xz);
        if h<.004+d*.00075 {
            let e=.016;
            let v=vec2f(e,0.);
            let slope=vec2f(sandHeight(p.xz-v)-sandHeight(p.xz+v),sandHeight(p.xz-v.yx)-sandHeight(p.xz+v.yx))/(2.*e);
            let normal=normalize(vec3f(slope.x,1.,slope.y));
            let sunlit=smoothstep(-.125,.39,dot(normal,normalize(vec3f(.89,.18,.51))));
            let grain=noise(p.xz*86.);
            let ridge=p.z*44.+2.8*sin(1.7*p.x+.28*p.z)+3.*noise(p.xz*1.6)+p.y*26.;
            let sand=sin(ridge)+.31*sin(ridge*2.);
            let surface=.89+.16*grain+.13*sand*(1.-smoothstep(.005,.032,footprint(d)));
            let rim=pow(1.-saturate(-dot(normal,normalize(ray))),7.);
            let color=mix(vec3f(.093,.066,.103),tint*.63,sunlit)*surface+tint*rim*.31;
            let air=exp(-.027*d)*(1.-smoothstep(18.,32.,d));
            return mix(sky,vec4f(color,0.),air);
        }
        d+=max(.025+d*.016,h*.75)/length(ray);
        if d>39. || p.y>2.3 {break;}
    }
    return sky;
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

/// Les trois retraits des boiseries laissent voir les joues et le dessous des rayons.
fn library(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let side=select(-1.,1.,ray.x>0.);
    let plane=select(0.,4.7,ray.y>0.);
    var d=min(64.,abs(plane-eye.y)/max(.001,abs(ray.y)));
    let wall=(2.34-side*eye.x)/max(.001,abs(ray.x));
    var shelf=0;
    var trim=0.;
    // Chaque saillie est une boîte allongée. On conserve sa face la plus proche.
    for(var i=1;i<=3;i++){
        let depth=.13*f32(i);
        let front=wall-depth/max(.001,abs(ray.x));
        if front>=d {continue;}
        let hit=eye+ray*front;
        let offset=select(hit.y,hit.z,i==3);
        let slope=select(ray.y,ray.z,i==3);
        let gap=select(.59,3.125,i==3);
        let width=select(.045,.109,i==3);
        let x=(fract(offset/gap+.5)-.5)*gap;
        var edge=0.;
        if abs(x)>width {
            edge=(fract(-sign(slope)*x/gap)*gap-width)/max(.0001,abs(slope));
        }
        let dist=front+select(edge,0.,i==1);
        if dist<d && dist<wall {d=dist;shelf=i;trim=select(1.,.51,edge>0.);}
    }
    let p=eye+ray*d;
    let lamp=vec2f((fract(p.z/3.125+.5)-.5)*3.125,p.y-2.27);
    let light=exp(-2.3*length(lamp));
    let wood=vec3f(.38,.165,.062);
    let grain=noise(p.zy*vec2f(48.,3.)+noise(p.zy*4.));
    var c=wood*(.41+.34*grain);
    if shelf>0 {
        let y=fract(p.y/.59);
        if shelf==1 {
            let id=vec2f(p.z*8.3,floor(p.y/.59));
            let seed=hash(id);
            let book=vec2f(fract(id.x),(y-.078)/(.62+.23*seed));
            c=binding(book,seed,footprint(d))*(1.-smoothstep(.967,1.,book.y));
            c*=smoothstep(.066,.19,y)*(1.-.66*smoothstep(.61,.96,y));
            c+=wood*.24*exp(-67.*abs(book.y-1.));
        } else {
            let x=select(abs(y-.5)*.59-.25,abs(lamp.x),shelf==3);
            let gilding=exp(-230.*abs(x-.017))+.43*exp(-186.*abs(x-.084));
            c=(wood*(.46+.33*grain)+tint*.61*gilding)*trim;
            if shelf==3 {
                c*=.81+.19*cos(158.*x);
                let shade=abs(lamp.y)+.92*abs(lamp.x);
                c+=tint*(1.-smoothstep(.13,.15,shade))*(1.75-.91*cos(lamp.x*112.));
                c+=tint*.68*exp(-99.*abs(shade-.173));
            }
        }
        c=c*(.95+2.6*light)+tint*(.56*light+.89*exp(-17.*length(lamp)));
    } else {
        let tile=fract(p.xz*vec2f(1.9,.38)+vec2f(0.,hash(vec2f(p.x*1.9,0.))));
        let edge=min(.5-abs(tile.x-.5),.5-abs(tile.y-.5));
        let plank=noise(p.xz*vec2f(51.,2.8));
        let pool=exp(-.95*length(vec2f(2.2-abs(p.x),lamp.x)));
        c=wood*(.38+.52*plank)*(.53+.47*smoothstep(.0,.018,edge));
        if plane>0. {
            let skylight=smoothstep(.19,.27,.87-abs(p.x))*smoothstep(.04,.11,abs(lamp.x));
            c=mix(c,tint*(.22+.61*ornament(p.xz*.87)),skylight);
        } else {
            let carpet=abs(p.x);
            let runner=vec3f(.23,.047,.032)*(.68+.32*noise(p.xz*136.));
            let filigree=exp(-188.*abs(carpet-.61))+.61*ornament(p.xz*4.4)*smoothstep(.42,.49,carpet);
            c=mix(c,runner+tint*filigree*.52,1.-smoothstep(.63,.65,carpet));
        }
        c+=tint*pool*(.25+.75*plank);
    }
    let air=exp(-d*(.031+.072*u.b.y));
    let glow=exp(-5.*length(ray.xy-vec2f(.0,.032)));
    return distant(mix(vec3f(.026,.013,.024)+.49*tint*glow,c,air),smoothstep(5.,9.,d*ray.z));
}

/// Intersecte un prisme hexagonal terminé par six pans inclinés. Les faces
/// opposées bornent l'entrée et la sortie du rayon à travers le minéral.
fn crystalHit(o:vec3f,r:vec3f,size:f32,height:f32)->vec4f {
    var near=0.;
    var far=200.;
    var face=vec3f(0.);
    var axis=vec2f(.8660254,.5);
    for(var j=0;j<6;j++){
        let side=dot(o.xz,axis);
        let speed=dot(r.xz,axis);
        let wall=(size-side)/select(speed,.00001,abs(speed)<.00001);
        let slope=speed+.67*r.y;
        let roof=(.67*(height-o.y)-side)/select(slope,.00001,abs(slope)<.00001);
        if speed<0. {
            if wall>near {near=wall;face=vec3f(axis.x,0.,axis.y);}
        } else {far=min(far,wall);}
        if slope<0. {
            if roof>near {near=roof;face=vec3f(axis.x,.67,axis.y);}
        } else {far=min(far,roof);}
        if near>=far {return vec4f(-1.);}
        axis=mat2x2f(.5,.8660254,-.8660254,.5)*axis;
    }
    return vec4f(normalize(face+vec3f(.00001)),select(-1.,near,near<far && near>0. && o.y+r.y*near>0.));
}

/// Cristaux sur deux versants. La seconde visée sous le sol donne le reflet du même prisme.
fn crystals(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let glow=exp(-4.*length(q-vec2f(.19,.21)));
    var room=distant(vec3f(.026,.018,.11)+tint*(.16+.78*glow),.91);
    let ground=eye.y/max(.0001,-ray.y);
    let pavement=eye.xz+ray.xz*ground;
    let caustic=cloud(pavement*vec2f(1.8,4.6));
    let gloss=tint*(.061+.36*caustic*caustic);
    let floorWeight=1.-smoothstep(9.,27.,ground);
    room=mix(room,vec4f(gloss,0.),floorWeight);
    for(var i=6;i>=0;i--){
        let layer=floor(eye.z/2.5)+1.+f32(i);
        let z=layer*2.5;
        let dz=z-eye.z;
        let x=eye.x+ray.x*dz/ray.z;
        let lane=floor(x/3.2);
        let n=hash(vec2f(lane,layer));
        let rot=n*2.6;
        let turn=mat2x2f(cos(rot),sin(rot),-sin(rot),cos(rot));
        let origin=vec2f((lane+.5)*3.2,z);
        let offset=turn*(eye.xz-origin);
        let dir=turn*ray.xz;
        var mirror=false;
        var o=vec3f(offset.x,eye.y,offset.y);
        var r=vec3f(dir.x,ray.y,dir.y);
        let span=.31+.40*n;
        let height=1.45+1.96*n;
        var hit=crystalHit(o,r,span,height);
        if hit.w<0. && ground*ray.z<dz+1. {
            o.y=-o.y;
            r.y=-r.y;
            hit=crystalHit(o,r,span,height);
            mirror=true;
        }
        if hit.w<0. {continue;}
        let p=o+hit.w*r;
        let fresnel=pow(1.-saturate(-dot(normalize(r),hit.xyz)),3.);
        let bounce=reflect(normalize(r),hit.xyz);
        let inclusion=cloud(p.xy*3.+p.z*1.9);
        let fault=exp(-63.*abs(.46-inclusion));
        let facet=mix(tint,vec3f(.49,.31,.99),saturate(p.y*.29+.14*bounce.x));
        let strip=exp(-13.*abs(bounce.x-.41+.18*p.y))+.61*exp(-27.*abs(bounce.y+.32));
        let seam=abs(max(abs(p.x)*.866+.5*abs(p.z),abs(p.z))-span);
        let extent=min(span,.67*(height-p.y));
        let edge=exp(-71.*abs(abs(dot(p.xz,normalize(vec2f(-hit.z,hit.x))))-extent*.577));
        let sheen=.27+.21*bounce.z+.34*inclusion+.46*fresnel+.13*fault+.91*edge;
        var color=facet*sheen+vec3f(.81,.93,1.)*(strip*1.05+.41*fresnel);
        color+=tint*(.56*exp(-6.*p.y)+.37*exp(-39.*seam)*step(.1,hit.y));
        let weight=smoothstep(.23,1.81,dz)*(1.-smoothstep(11.,17.5,dz))*exp(-hit.w*.048);
        room=mix(room,vec4f(color,0.),weight*select(.89,u.b.w*.76,mirror));
    }
    return room;
}

/// Cyclorama satiné. Le podium fixe est formé de deux disques avec une tranche et une ombre au sol.
fn studio(eye:vec3f,ray:vec3f)->vec3f {
    let origin=vec3f(eye.xy,3.8*tanh(eye.z/4.));
    let back=(10.-origin.z)/ray.z;
    var d=min(back,origin.y/max(.00001,-ray.y));
    let p=origin+ray*d;
    let bend=smoothstep(7.,10.,p.z);
    let soft=exp(-.12*dot(p.xy-vec2f(-2.6,3.8),p.xy-vec2f(-2.6,3.8)));
    let radius=length(p.xz-vec2f(0.,6.1));
    var shade=.37+.17*bend+.42*soft+.23*exp(-.17*radius*radius)-.21*exp(-2.*abs(radius-2.14));
    let dir=normalize(ray.xz);
    let at=origin.xz-vec2f(0.,6.1);
    let b=dot(at,dir);
    for(var j=0;j<2;j++){
        let r=2.15-.31*f32(j);
        let height=.13+.13*f32(j);
        let det=b*b+r*r-dot(at,at);
        if det<0. {continue;}
        let near=(-b-sqrt(det))/length(ray.xz);
        let top=(origin.y-height)/max(.00001,-ray.y);
        let t=max(near,top);
        if t>=d || t*length(ray.xz)>-b+sqrt(det) {continue;}
        d=t;
        let pos=at+ray.xz*d;
        let rim=exp(-89.*abs(length(pos)-r));
        let lit=.67-.055*pos.x+.21*rim-.09*exp(-.9*dot(pos,pos));
        shade=select(.31-.098*pos.x+.14*exp(-91.*abs(origin.y+d*ray.y-height)),lit,top>=near);
    }
    return u.tint.rgb*shade+vec3f(.082,.043,.029)*soft;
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

/// Veines irrégulières et grain du marbre, en coordonnées du bâtiment.
fn masonry(p:vec2f,base:vec3f,width:f32)->vec3f {
    let n=noise(p*2.7+u.fx.w);
    if width>.032 {return base*(.84+.28*n);}
    let stone=noise(p*13.+n*2.);
    let grain=(noise(p*84.)-.5)*(1.-smoothstep(.006,.026,width));
    let vein=abs(n+.16*stone+.034*grain-.58);
    let gold=select(.13,.41,u.fx.z==2.);
    return base*(.73+.27*n+.2*stone+.16*grain-.27*exp(-62.*vein))
        +u.tint.rgb*gold*exp(-88.*abs(vein-.028))*(1.-smoothstep(.004,.032,width));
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
    let closest=vec2f(abs(p.x)-select(2.5,3.21,spacing>4.),(fract(p.y/spacing+.5)-.5)*spacing);
    let alley=u.fx.z==15.||u.fx.z==18.;
    let shadow=exp(-4.3*max(0.,length(closest)-.53))*select(1.,0.,alley);
    let beam=smoothstep(.22,.88,abs(sin((p.y+.71*p.x)*3.14159/spacing)));
    let pattern=1.-(.38*line+.54*frame)*(1.-smoothstep(.012,.065,width));
    let floorColor=base*exposure*pattern*(.47+.48*beam)*(1.-.73*shadow);
    let fresnel=.62+.29*smoothstep(2.,11.,dist);
    let pool=exp(-1.6*length(vec2f(abs(p.x)-1.64,closest.y)));
    let shine=pool*.28+.055*exp(-6.*abs(abs(p.x)-1.64))+.21*frame*(1.-smoothstep(.012,.065,width));
    return vec4f(floorColor+u.tint.rgb*shine*(1.-shadow),u.b.w*fresnel*(1.-.61*shadow)*(.86+.14*slab));
}

/// Lanterne en cuivre ajouré, verre ambré et chaîne de suspension.
fn luminaire(v:vec2f,width:f32,large:bool)->vec4f {
    let p=v*select(1.13,.77,large);
    let x=abs(p.x);
    let y=abs(p.y);
    let halo=length(p*vec2f(1.,.81));
    if halo>1.8 && x>.14 {return vec4f(0.);}
    let shape=max(x+.71*max(0.,y-.106)-.098,y-.252);
    let window=1.-smoothstep(-width,width,shape);
    let bevel=abs(x-.064);
    let metal=smoothstep(.002,.006+width,bevel)*(1.-smoothstep(.102,.112+width,y));
    let copper=vec3f(1.,.59,.18)*(.19+.58*exp(-155.*abs(y-.124))+.23*cos(x*160.)+.26*exp(-282.*bevel));
    let star=ornament(p*vec2f(8.,9.)+.5);
    let glass=vec3f(1.,.57,.14)*(.82+.21*cos(p.x*45.)-.39*star)+vec3f(2.9,2.38,1.56)*exp(-17.*halo);
    let body=mix(copper,glass,metal*smoothstep(.0,.011,-shape));
    let chain=step(.24,p.y)*(1.-smoothstep(.002,.005+width,x));
    let light=.73*exp(-6.*halo)+.075*exp(-1.6*halo);
    return vec4f(body*window+vec3f(1.,.53,.14)*(light+.23*chain),max(window,.71*chain));
}

/// Intersections du rayon avec les tambours du fût, de la base et du chapiteau.
fn pier(p:vec2f,q:vec2f,radius:f32,spring:f32,w:f32)->vec4f {
    let inv=inverseSqrt(1.+q.x*q.x);
    let offset=p.x*inv;
    let middle=-offset*q.x*inv;
    if abs(offset)>radius+.23+w || abs(p.y+middle*q.y)>spring+abs(q.y)*.65+w {return vec4f(0.);}
    // Du tailloir au fût. Le premier disque visible peut être vu de dessous ou de dessus.
    let rims=vec4f(.216,.16,.102,.049);
    let depths=vec4f(.124,.226,.348,.47);
    var closest=1.;
    var result=vec4f(0.);
    for(var i=0;i<5;i++){
        let r=radius+select(rims[min(i,3)],0.,i==4);
        if abs(offset)>r+w {continue;}
        let half=inv*sqrt(max(0.,r*r-offset*offset));
        var t=middle-half;
        var y=abs(p.y+t*q.y);
        var normal=0.;
        var edge=r-abs(offset);
        if i<4 {
            let top=y>spring*.5;
            let height=depths[i]*select(.82,1.,top);
            let margin=height-select(y,spring-y,top);
            if margin<0. {
                let slope=q.y*sign(p.y+t*q.y)*select(-1.,1.,top);
                if slope<=0. {continue;}
                t-=margin/slope;
                edge=min(edge,(middle+half-t)*slope);
                if edge< -w {continue;}
                y=abs(p.y+t*q.y);
                normal=select(1.,-1.,top);
            }
        }
        if t<closest {
            closest=t;
            result=vec4f(atan2(p.x+t*q.x,-t),p.y+t*q.y,normal,smoothstep(-w,w,min(edge,spring-y)));
            if normal==0. {break;}
        }
    }
    return result;
}

/// Éclairage du marbre poli, bagues de bronze et palmettes du chapiteau.
fn capital(hit:vec4f,row:f32,spring:f32,stone:vec3f,w:f32,k:i32)->vec3f {
    let angle=hit.x;
    let y=abs(hit.y);
    let h=min(y/.82,spring-y);
    let detail=1.-smoothstep(.012,.046,w);
    let gold=mix(vec3f(1.,.62,.21),u.tint.rgb,.26);
    let night=k==2||k==19||k==20||k==21;
    let lamp=exp(-1.7*abs(y-spring+.31));
    let radial=vec2f(sin(angle),cos(angle));
    let lit=max(0.,dot(radial,vec2f(.89,.46)));
    let rim=pow(abs(radial.x),5.);
    let streak=pow(max(0.,cos(angle-.78)),54.)+.67*pow(max(0.,cos(angle+1.06)),91.);
    let shadow=(.47+.53*smoothstep(0.,.57,y))*(1.-.52*exp(-7.*abs(spring-y-.48)));
    let uv=vec2f(angle*.44+row,y);
    let marble=masonry(uv,select(stone,stone*.37+vec3f(.013,.023,.043),k==2),w);
    let groove=.5+.5*cos(angle*26.);
    let flute=select(.025,.16,k==12||k==13||k==17);
    var body=marble*(.32+.67*lit+.16*rim-flute*groove*detail)*select(1.,.58,night);
    body+=gold*(.31*streak+.11*rim+.33*lamp*abs(radial.x));
    if k==2 {
        let reflection=exp(-31.*abs(radial.x+.63))+.74*exp(-52.*abs(radial.x-.85));
        body+=marble*.15+gold*reflection*(.12+.55*lamp);
    }
    if hit.z!=0. {return mix(stone,gold,.4)*(.31+.14*hit.z)*(.71+.59*lit);}
    if h<.56 {
        let edges=abs(vec4f(h)-vec4f(.124,.226,.348,.47));
        let dist=min(min(edges.x,edges.y),min(edges.z,edges.w));
        let fillet=exp(-67.*abs(dist-.021));
        let leaf=abs(fract(angle*2.865)-.5);
        let petals=abs(length(vec2f(leaf,(h-.197)*2.8))-.438);
        let relief=detail*(exp(-27.*petals)+.42*exp(-47.*abs(leaf-.11)));
        let glint=.09+.46*lit+.92*streak+.38*fillet+.43*relief;
        let brass=gold*glint*(.73+.27*lamp+.27*rim)+vec3f(1.,.96,.79)*fillet*.49*streak;
        let gilt=select(.45,1.,k==2||k==17||k==20);
        body=mix(body,brass,gilt*(1.-smoothstep(.462,.48,h)));
        body+=gold*(.22*fillet+.26*relief+.56*exp(-106.*abs(h-.522)));
        body*=1.-.77*exp(-96.*dist);
    } else if k==10||k==17 {
        body+=ornament(uv*2.6)*gold*.28*(.34+lit)*detail;
    }
    return body*shadow*select(1.,.51,k==20);
}

/// Deux sections de l'ogive bornent l'intrados. Les motifs suivent son épaisseur.
fn vault(p:vec2f,q:vec2f,span:f32,spring:f32,stone:vec3f,w:f32,k:i32)->vec4f {
    let peak=select(.39,1.08,k==16||k==17||k==10||k==2);
    let radius=span-.518+peak;
    let reach=select(.415,.213,span>2.5)*q;
    let front=vec2f((fract((p.x-reach.x)/(span*2.)+.5)-.5)*span*2.,p.y-reach.y);
    let back=vec2f((fract((p.x+reach.x)/(span*2.)+.5)-.5)*span*2.,p.y+reach.y);
    let h=vec2f(abs(front.y),abs(back.y))-spring;
    let x=abs(vec2f(front.x,back.x))+peak;
    let high=max(h,vec2f(0.));
    var arc=sqrt(x*x+high*high)-radius;
    if k==12||k==13 {
        arc+=select(.026,.066,k==13)*sin(23.*atan2(high,x))*smoothstep(vec2f(0.),vec2f(.36),high);
    }
    let mask=min(arc,h);
    let cover=smoothstep(-w,w,max(mask.x,mask.y));
    if cover<=0. {return vec4f(0.);}
    let depth=clamp(-mask.x/max(.0001,mask.y-mask.x),0.,1.);
    let at=mix(front,back,depth);
    let angle=atan2(max(0.,abs(at.y)-spring),abs(at.x)+peak);
    let detail=1.-smoothstep(.012,.049,w);
    let gold=mix(vec3f(1.,.693,.3),u.tint.rgb,.26);
    let night=k==2||k==19||k==20||k==21;
    let sunlight=select(1.,.37,night);
    let marble=masonry(vec2f(front.x,abs(front.y)),stone,w);
    let border=arc.x;
    let joint=abs(fract(angle*12.5)-.5);
    let grooves=abs(vec3f(border)-vec3f(.046,.29,.372));
    let strip=min(grooves.x,min(grooves.y,grooves.z));
    let frieze=ornament(vec2f(angle*13.,(border-.048)*4.12));
    let fillet=.55*exp(-75.*strip)+.17*exp(-144.*abs(strip-.029));
    let light=.59+.21*front.x/span+.12*noise(front*1.17);
    var face=marble*sunlight*light;
    if k==13 {
        face=mix(face,select(vec3f(.53,.153,.062),vec3f(.96,.84,.64),joint>.25),1.-smoothstep(.28,.31,border));
    }
    if border<.33 {
        face*=.69+.26*light;
        face+=gold*(.14+.48*detail*frieze)*(.47+.53*light);
        face*=1.-.41*detail*exp(-54.*joint);
    } else {
        let motif=ornament(front*1.74);
        face+=gold*.14*detail*motif;
        let roundel=length(vec2f(abs(front.x)-span,abs(front.y)-spring-1.11));
        face+=gold*(.39*exp(-63.*abs(roundel-.286))+.22*exp(-46.*abs(roundel-.336)));
    }
    face=face*(1.-.63*exp(-52.*abs(strip-.014)))+gold*fillet;
    let band=abs(depth-.5);
    let relief=ornament(vec2f(angle*9.,depth*2.));
    let reveal=stone*sunlight*(.14+.19*band)+gold*(.24*exp(-36.*abs(band-.39))+.18*relief*detail);
    return vec4f(mix(reveal,face,smoothstep(-w,w,mask.x))*select(1.,.53,k==20),cover);
}

/// Galeries à travées successives, vues directement ou dans le marbre du sol.
fn arcade(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let gold=vec3f(1.,.699,.316);
    let tint=u.tint.rgb;
    let night=k==2||k==15||k==19||k==20||k==21;
    let court=k==14||k==16||k==19;
    let alley=k==15||k==18;
    let spacing=select(select(3.55,3.04,alley||k==20),5.64,court);
    let aisle=select(2.5,3.21,court);
    let pixel=footprint(1.);
    let q=ray.xy/ray.z;
    let floorD=eye.y/max(-ray.y,.0001);
    let floorP=eye.xz+floorD*ray.xz;
    let courtScale=select(1.,.82,k==14);
    let roughness=noise(floorP*vec2f(2.6,9.3))-.5;
    let scatter=select(0.,.016*roughness,q.y<-.028*eye.y);
    let skyUV=vec2f(q.x+.013*eye.x,abs(q.y)+scatter)*courtScale;
    let sun=length(skyUV-select(vec2f(.107,.223),vec2f(-.124,.213),k==16));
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
        let trim=exp(-43.*abs(door-.21))+exp(-31.*abs(window-.086));
        let bands=exp(-13.*abs(y-2.52))+exp(-21.*abs(y-height+.19));
        let light=exp(-2.1*length(vec2f(x,y-2.29)));
        let blocks=vec2f(x*1.77+.5*floor(y*3.4),y*3.4);
        let joint=abs(fract(blocks)-.5);
        let grout=smoothstep(.43,.5,max(joint.x,joint.y))*(1.-smoothstep(.012,.036,w));
        let plaster=masonry(vec2f(x,y),stone,w)*(.5+.41*seed+.24*hash(blocks)-.16*grout);
        var facade=plaster*(ambient+.74*light)*(1.-.52*bands)+.19*warm*trim;
        if door<.19 {
            let wedge=select(y*3.2,atan2(y-1.42,abs(x)+.001)*4.46,y>1.42);
            let edge=smoothstep(.026,.073,abs(fract(wedge)-.5));
            facade=plaster*(.54+.63*light+.39*edge)*ambient;
        }
        // Les menuiseries se trouvent en retrait de la façade.
        let recess=ray.zy*(.15/max(.001,abs(ray.x)));
        let inside=vec2f(x+recess.x,abs(uv.x+recess.y));
        if door<0. {
            let inset=length(vec2f(inside.x,max(0.,inside.y-1.42)))-.69;
            let plank=fract(abs(inside.x)*6.);
            let stud=length(vec2f(plank-.5,abs(inside.y-.93)*7.-2.9));
            let timber=vec3f(.24,.114,.044)*(.54+.24*noise(inside*vec2f(26.,2.))+.18*smoothstep(.02,.08,plank));
            let ring=abs(abs(inside.x)-.123)+abs(inside.y-.93);
            let wood=timber*ambient+warm*(.36*exp(-9.*stud)+.69*exp(-124.*abs(ring-.064)));
            facade=mix(wood,plaster*ambient*.46,smoothstep(-w,w,inset))*(.61+.39*smoothstep(.0,.21,-door));
        }
        if window<0. {
            let lines=abs(fract(inside*vec2f(6.,4.))-.5);
            let screen=step(.12,min(lines.x,lines.y))*(.51+.43*ornament(inside*4.));
            let inset=max(abs(inside.x)-.54,abs(inside.y-3.31)-.69);
            facade=mix(warm*(.054+screen*select(.17,.91,night)),plaster*.39,smoothstep(-w,w,inset));
        }
        facade+=warm*.26*exp(-58.*abs(y-2.52));
        facade*=.46+.54*smoothstep(.0,.48,y);
        room=mix(room,vec4f(facade,0.),smoothstep(-w,w,wall)*(1.-smoothstep(20.,50.,dist)));
    }
    var floorLayer=vec4f(0.);
    if onFloor {
        let surface=paving(floorP,floorD,spacing,stone,ambient);
        let visibility=1.-smoothstep(10.,32.,floorD);
        floorLayer=vec4f(surface.rgb,(1.-surface.w)*visibility);
    }
    let spring=select(select(2.84,2.38,k==13||k==10),3.12,k==17||k==20);
    let radius=select(select(.394,.329,k==13||k==14),.44,k==2);
    // Les arcades latérales des cours laissent la perspective ouverte jusqu'à la coupole.
    if court {
        let side=select(-1.,1.,q.x>=0.);
        let slope=1./max(.001,abs(q.x));
        let z=(aisle-side*eye.x)*slope;
        let x=(fract((eye.z+z)/spacing)-.5)*spacing;
        let y=eye.y+q.y*z;
        let w=pixel*z*slope;
        let arch=vault(vec2f(x,y),vec2f(1.,q.y)*slope,spacing*.5,spring,stone,w,k);
        let fade=1.-smoothstep(15.,23.,z);
        room=mix(room,vec4f(mix(fog,arch.rgb,exp(-z*(.012+.072*u.b.y))),0.),arch.a*fade);
    }
    var color=vec3f(0.);
    var through=1.;
    let count=select(7,3,court);
    for(var i=0;i<=count;i++){
        let row=floor(eye.z/spacing)+1.+f32(i);
        let dz=row*spacing-eye.z;
        let d=dz/ray.z;
        let pt=eye.xy+q*dz;
        var reflected=pt.y<0.;
        let pos=pt+vec2f(0.,scatter*min(4.,d)*smoothstep(.1,.77,-pt.y));
        let local=select(fract(pt.x/5.+.5)*5.-2.5,pt.x,court||alley);
        let x=abs(local);
        let w=pixel*d+(.004+.0019*d)*smoothstep(.1,.77,-pt.y);
        let fade=smoothstep(.15,.83,d)*(1.-smoothstep(f32(count)-select(1.4,0.,court),f32(count)+1.,dz/spacing));
        let depth=exp(-d*(.012+.072*u.b.y));
        var layer=vec4f(0.);
        if !alley {
            if !court && abs(pos.y)+abs(q.y)*.42>spring-w {
                layer=vault(vec2f(local,pos.y),q,2.5,spring,stone,w,k);
            }
            if k==21 && x>1.23 && abs(pos.y)<spring {
                let uv=vec2f(x-1.23,abs(pos.y))*2.28;
                let cell=abs(fract(uv)-.5);
                let lattice=abs(cell.x+cell.y-.51);
                let star=ornament(uv);
                let mesh=min(lattice,min(uv.x,uv.y)*.45);
                let wood=vec3f(.22,.084,.027)*(.53+.81*star+.23*sin(pos.y*72.));
                let bevel=gold*.28*exp(-116.*abs(mesh-.045));
                let frame=1.-smoothstep(.036,.054+w,mesh);
                layer=mix(layer,vec4f(wood+bevel,1.),max(frame,star));
            }
            let offset=local-select(-aisle,aisle,local>=0.);
            let hit=pier(vec2f(offset,pos.y),q,radius,spring,w);
            if hit.a>0. {
                reflected=hit.y<0.;
                let body=capital(hit,row+floor(pt.x/5.)*2.71,spring,stone,w,k);
                layer=vec4f(mix(layer.rgb,body,hit.a),max(layer.a,hit.a));
            }
        }
        // L'accumulation de l'avant vers le fond s'arrête dès le premier obstacle opaque.
        if onFloor && reflected {
            color+=through*floorLayer.a*floorLayer.rgb;
            through*=1.-floorLayer.a;
            onFloor=false;
        }
        color+=through*layer.a*fade*mix(fog,layer.rgb,depth);
        through*=1.-layer.a*fade;
        if through<.002 {break;}
        if court || k==18 || (alley && x>2.51) {continue;}
        let y=abs(pos.y);
        let seed=hash(vec2f(row,sign(local)));
        let lampX=select(select(1.69,1.11,k==21),1.23+.46*seed,alley||k==20);
        let lampY=select(spring-.66,1.94+.72*seed,alley||k==20);
        let v=vec2f(x-lampX,y-lampY);
        if k!=20 && abs(v.x)>1.59 {continue;}
        let lamp=luminaire(v,w,alley);
        var glow=lamp.rgb;
        if alley {
            let cable=2.92+.094*x*x-y;
            glow=glow*step(0.,cable)+warm*.33*exp(-150.*abs(cable));
        }
        if k==20 {
            // Les deux intersections avec le cerceau portent les pendeloques en verre.
            let dx=sign(local)*q.x;
            let inv=inverseSqrt(1.+dx*dx);
            let along=v.x*inv;
            let arc=sqrt(max(0.,.49-along*along));
            let z=(-along*dx+vec2f(-arc,arc))*inv;
            let h=v.y+z*q.y*sign(pos.y);
            let a=atan2(v.x+z*dx,-z);
            let beads=abs(fract(a*5.73)-.5);
            let glass=exp(-19.*beads-48.*abs(h+.153+.05*cos(a*6.)));
            let chains=exp(-34.*beads)*smoothstep(vec2f(-.21),vec2f(-.13),h)*(1.-smoothstep(vec2f(-.02),vec2f(0.),h));
            let hoop=exp(-66.*abs(h))+.37*exp(-95.*abs(h-.044))+.46*exp(-15.*beads-26.*abs(h));
            let edge=1.-smoothstep(.698,.71+w,abs(along));
            let arm=abs(abs(v.x)*1.13+v.y-.79);
            glow+=warm*(dot(hoop+chains*.65,vec2f(1.))*edge+.62*exp(-94.*arm)*step(.0,v.y));
            glow+=vec3f(1.,.89,.69)*(glass.x+glass.y)*edge*2.1;
        }
        color+=through*fade*depth*glow*select(.47,1.,night);
        if !alley || y<2.92+.094*x*x {through*=1.-lamp.a*fade;}
    }
    if onFloor {room=mix(room,vec4f(floorLayer.rgb,0.),floorLayer.a);}
    room=vec4f(color,0.)+through*room;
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
    let clouds=cloud(q*vec2f(4.5,12.)+u.fx.w+vec2f(.013*u.fx.y,0.));
    var sky=mix(haze,zenith,smoothstep(-.032,.39,q.y));
    sky+=vec3f(.32,.23,.17)*smoothstep(.48,.82,clouds);
    if gold {
        sky=mix(sky,vec3f(1.,.51,.19),.41*exp(-3.*sun));
        sky+=vec3f(.47,.19,.04)*exp(-9.*abs(q.y-.09))*(.21+clouds);
    }
    if night {sky=galaxy(q)*.65+vec3f(.032,.19,.23)*exp(-6.*abs(q.y));}
    if k==29 {sky=mix(sky,vec3f(.034,.49,.81),.41);}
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
    let distantHill=select(mix(vec3f(.28,.217,.138),haze,.48+sun*.26),vec3f(.015,.13,.14),garden);
    let farHill=.054+noise(vec2f(q.x*8.+.032*eye.x,u.fx.w))*.06;
    var room=mix(bg,vec4f(mix(distantHill,haze,.58),0.),1.-smoothstep(farHill-.013,farHill+.003,horizon));
    room=mix(room,vec4f(distantHill,0.),1.-smoothstep(ridge-.008,ridge+.001,horizon));
    let earth=select(tint*(.26+.32*sun),vec3f(.009,.049,.039),garden);
    let shafts=exp(-18.*length((q+vec2f(.238,-.159))*vec2f(1.,.51)));
    room+=vec4f(select(vec3f(1.,.74,.34),vec3f(.23,.89,1.),garden)*shafts*.61,0.);
    room=mix(room,vec4f(earth,0.),1.-smoothstep(-.065,.003,horizon));
    for(var i=8;i>=0;i--){
        let row=floor(eye.z/.79)+1.+f32(i);
        // Chaque sillon est légèrement incliné, les épis proches se détachent des rangs voisins.
        let slope=.23*(hash(vec2f(row,19.))-.5);
        let d=(row*.79-eye.z+slope*eye.x)/max(.05,ray.z-slope*ray.x);
        let z=eye.z+d*ray.z;
        let p=eye.xy+ray.xy*d;
        let seed=hash(vec2f(row,19.));
        let height=select(1.34,1.17,garden)*(.89+.22*seed);
        let h=(p.y-.125*sin(.87*p.x+z*.43)+.079*cos(2.4*p.x-.84*z))/height;
        let fade=smoothstep(.35,1.52,d)*(1.-smoothstep(4.8,7.11,z-eye.z));
        if h<0. || h>1. || fade==0. {continue;}
        let wind=.074*sin(2.46*p.x+z+1.27*time)+.037*sin(5.1*p.x+z*2.7+.86*time);
        let x=(p.x+wind*h*h+.046*sin(z*1.6+p.x*4.3+time)*h)/height+4.*seed;
        let focus=footprint(d)/height+.005*exp(-1.61*d);
        let glint=noise(vec2f(p.x*3.1+z*.5,time*.71+z));
        let light=select((.49+1.25*sun)*(.77+.47*seed)*(.39+.91*h)*(.81+.43*glint+wind),.33+.63*h+.39*glint,garden);
        let warmth=select(mix(vec3f(1.),tint,.29),vec3f(.53,.87,1.05),garden);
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
            let light=exp(-radius*890.)+.34*exp(-radius*73.)+.066*exp(-radius*13.);
            let fade=smoothstep(.41,2.,d)*(1.-smoothstep(6.,10.,z-eye.z));
            room+=vec4f(tint*step(.74,id)*light*fade*pulse*1.65,0.);
        }
    }
    return room;
}

/// Renvoie la première intersection du rayon avec un tronc ou une branche.
/// On redresse le cône dans le plan XZ avant de résoudre le second degré.
fn timber(hit:vec4f,eye:vec3f,ray:vec3f,root:vec3f,tip:vec3f,radius:f32,end:f32,k:i32,seed:f32)->vec4f {
    let span=tip.y-root.y;
    var axis=(tip.xz-root.xz)/span;
    let taper=(end-radius)/span;
    let p=eye-root;
    var o=p.xz-axis*p.y;
    if k==22 || k==23 || k==27 {
        // Tangente locale à l'axe courbé. Le déplacement s'annule aux deux extrémités.
        let t=saturate((p.y-p.z*ray.y/ray.z)/span);
        let curve=vec2f(seed-.5,fract(seed*53.)-.5)*min(1.48,span*.78);
        let slope=curve*(1.-2.*t)/span;
        o-=curve*t*t+slope*p.y;
        axis+=slope;
    }
    let v=ray.xz-axis*ray.y;
    let ro=radius+taper*p.y;
    let dr=taper*ray.y;
    let a=dot(v,v)-dr*dr;
    let b=dot(o,v)-ro*dr;
    let det=b*b-a*(dot(o,o)-ro*ro);
    if det<=0. || abs(a)<.00001 {return hit;}
    let d=(-b-sqrt(det))/a;
    let y=p.y+ray.y*d;
    if d<=.04 || d>=hit.w || y<0. || y>tip.y-root.y {return hit;}
    let n=normalize(o+v*d);
    if end>0. {return vec4f(n,-1.-seed,d);}
    let h=eye.y+d*ray.y;
    let grain=vec2f(atan2(n.y,n.x)*.46,h*.13)+seed;
    let fiber=noise(grain*62.);
    let side=saturate(dot(n,vec2f(-.82,-.16)));
    let lateral=grain.x*11.+seed*23.;
    let needles=noise(vec2f(lateral*8.,y*43.));
    let twig=cloud(vec2f(lateral*1.6,y*6.)+fiber*.55);
    let bough=noise(vec2f(lateral,.31*y));
    let height=y/span-.17*bough-.14*twig-.07*fiber-.055*needles;
    if height<0. {return hit;}
    if k==25 {
        let rim=saturate(-dot(n,normalize(ray.xz)));
        let arm=noise(vec2f(lateral*.74,y*7.));
        if rim+.51*needles+.52*arm<1.09 || y/span>.82+.13*twig {return hit;}
        let fir=vec3f(.041,.156,.168)*(.41+.58*needles+.83*twig+.59*side);
        return vec4f(fir*(.61+.62*bough)*(.73+.46*arm),d);
    }
    let frost=smoothstep(.009,.17,height+.39*(twig-.5)+.21*(needles-.5));
    let pine=mix(vec3f(.024,.121,.137),vec3f(.87,.95,1.),frost);
    return vec4f(pine*(.24+.39*bough+.37*twig+.34*side+.31*needles),d);
}

/// Seule l'écorce visible reçoit les fibres, les anneaux et le reflet rasant.
/// Une graine négative dans le résultat distingue le bois des surfaces déjà colorées.
fn treeBark(hit:vec4f,eye:vec3f,ray:vec3f,k:i32)->vec3f {
    let n=hit.xy;
    let seed=-1.-hit.z;
    let h=eye.y+ray.y*hit.w;
    let grain=vec2f(atan2(n.y,n.x)*.46,h*.13)+seed;
    let fiber=noise(grain*62.);
    let side=saturate(dot(n,vec2f(-.82,-.16)));
    let sun=.69+.65*noise(vec2f(h*.66,seed*71.));
    let bark=cloud(grain*15.+fiber*.66);
    var c=mix(vec3f(.093,.048,.057),vec3f(.49,.31,.16),bark*bark+.19*fiber);
    if k==24 || k==29 {
        let cane=k==24;
        let ring=fract(h*select(6.7,1.81,cane)+seed*8.+select(bark*.41,.024*n.x,cane));
        let node=smoothstep(.86,.95,ring)-.85*smoothstep(.95,.99,ring);
        let shade=.57+.31*bark+.23*fiber+.31*ring-.53*node;
        c=select(vec3f(.55,.36,.19),vec3f(.38,.57,.11),cane)*shade;
        c+=vec3f(1.,.92,.63)*(.35*(1.-smoothstep(.0,.051,ring))+.15*pow(side,17.));
    }
    let rim=pow(1.-saturate(-dot(n,normalize(ray.xz))),3.);
    return c*sun*(.59+1.12*side)+vec3f(.31,.22,.11)*rim*side;
}

/// Échantillonne les feuilles dans le repère d'une couronne ellipsoïdale.
/// La normale oriente la lumière et le motif reste fixé sur le volume.
fn crown(hit:vec4f,eye:vec3f,ray:vec3f,center:vec3f,size:vec3f,k:i32,seed:f32)->vec4f {
    let o=(eye-center)/size;
    let v=ray/size;
    let t=-dot(o,v)/dot(v,v);
    let p=o+v*t;
    let disc=1.-dot(p,p);
    if disc<=0. {return hit;}
    let d=t-sqrt(disc/dot(v,v));
    if d<=.04 || d>=hit.w {return hit;}
    let n=o+d*v;
    let side=select(n.xy,n.zy,abs(n.x)>abs(n.z));
    let coord=select(side,n.xz,abs(n.y)>max(abs(n.x),abs(n.z)))+seed*12.;
    if k==28 || k==29 {
        let grain=cloud(coord*6.)+.4*noise(coord*41.);
        let stone=vec3f(.28,.27,.25)*(.28+.86*grain);
        let frost=smoothstep(.17,.39,n.y+.74*(grain-.7))*select(.0,1.,k==28);
        return vec4f(mix(stone,vec3f(.89,.94,1.),frost)*(.81+.46*n.y-.31*n.x),d);
    }
    let detail=noise(coord*63.);
    let lobe=noise(coord*5.1+detail*.46);
    if .7*disc<.54*lobe+.53*detail-.16 {return hit;}
    if k==24 {
        let leaves=specimen(15,vec2f(.5,.32)+.28*(2.*fract(coord*.49)-1.),footprint(d)*.25/size.x);
        return vec4f(leaves.rgb*(.54+.81*saturate(n.y)+.41*lobe),d);
    }
    let pink=k==23;
    let tile=select(select(0,select(1,13,seed>.54),pink),2,k==27);
    let uv=vec2f(.49,.634)+(.5-abs(2.*fract(coord*vec2f(.82,1.66)+detail*.037)-1.))*vec2f(.43,.147);
    let leaf=specimen(tile,uv,footprint(d)*.56/size.x);
    if leaf.a<.26 && disc<.61 {return hit;}
    let light=.51+.73*saturate(dot(n,vec3f(-.68,.7,.21)))+.34*lobe+.31*detail;
    var color=leaf.rgb/max(.31,leaf.a);
    color*=.73+.37*detail+.29*lobe;
    if pink {color=mix(color,vec3f(1.,.43,.57),.22);}
    return vec4f(color*light*(.67+.55*seed),d);
}

/// Palmes arquées sur un paraboloïde, découpées en folioles de part et d'autre de la nervure.
fn fronds(hit:vec4f,eye:vec3f,ray:vec3f,top:vec3f,r:f32,seed:f32,bamboo:bool)->vec4f {
    let o=eye-top;
    let a=dot(ray.xz,ray.xz)*.55/r;
    let b=dot(ray.xz,o.xz)*.55/r+.5*ray.y;
    let det=b*b-a*(o.y+.55/r*dot(o.xz,o.xz));
    if det<=0. {return hit;}
    for(var i=0;i<2;i++){
        let d=(-b+select(-1.,1.,i==1)*sqrt(det))/a;
        let p=(o.xz+d*ray.xz)/r;
        let radial=length(p);
        if d<=.04 || d>=hit.w || radial>1. {continue;}
        let angle=atan2(p.x,p.y)*1.59155+seed*9.+.09*sin(u.fx.y+top.z)*radial;
        let id=hash(vec2f(angle,top.z));
        let x=radial*(1.+.39*id);
        // L'écart au centre de la foliole reste distinct de l'indice entier sur DX12.
        let width=(angle-round(angle-.5)-.5)*x;
        let blade=fract(37.*x-abs(width)*13.);
        let midrib=abs(width)<.014;
        if x>1. || (!midrib && (abs(width)>select(.23,.096,bamboo)*sin(x*3.14) || (!bamboo && blade<.12))) {continue;}
        let shade=.77+.6*id+.47*select(blade,x,bamboo)+.41*select(0.,1.,midrib);
        return vec4f(mix(vec3f(.038,.19,.076),vec3f(.46,.62,.17),x)*shade,d);
    }
    return hit;
}

/// Chemin de terre, mousse, gravillons et pétales couchés sur le sol.
fn forestFloor(p:vec2f,k:i32,pixel:f32)->vec3f {
    let pink=k==23;
    let autumn=k==27;
    let n=cloud(p*1.35);
    let stone=noise(p*19.);
    let grain=noise(p*83.);
    let dirt=.36*n+.39*stone+.25*grain;
    let x=abs(p.x+.36*sin(p.y*.59)+.17*sin(p.y*1.83));
    let path=1.-smoothstep(.39,1.42,x+.65*(dirt-.5)+.46*(n-.5));
    let soil=mix(vec3f(.23,.105,.061),vec3f(.72,.49,.28),dirt);
    let moss=mix(vec3f(.04,.095,.044),vec3f(.37,.45,.111),dirt*dirt*1.42);
    var base=mix(moss,soil,path);
    if k==28 {base=mix(vec3f(.42,.59,.78),vec3f(.97,.98,1.),.61*n+.22*stone+.35*(1.-path));}
    if pink || autumn {
        let tint=select(vec3f(.94,.31,.04),vec3f(1.,.61,.71),pink);
        let carpet=smoothstep(.47,.76,dirt+.19*(1.-path)+.52*(n-.5));
        base=mix(base,tint*(.51+.75*grain),carpet*.89);
        for(var i=0;i<3;i++){
            let angle=1.91*f32(i)+.29;
            let turnGrid=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
            let grid=turnGrid*p*(6.8+3.7*f32(i))+vec2f(n,noise(p*2.7+17.))*1.6;
            let id=hash(grid);
            let f=fract(grid)-.5+(vec2f(id,hash(grid+49.))-.5)*.59;
            let turn=id*6.28;
            let v=mat2x2f(cos(turn),sin(turn),-sin(turn),cos(turn))*f;
            let petal=length(v*vec2f(1.,1.62))+.038*sin(v.x*19.);
            let aa=.03+min(.24,pixel*4.);
            let cover=1.-smoothstep(.22-aa,.22+aa,petal);
            let light=.72+.47*id+.61*v.x;
            let fade=1.-smoothstep(.047,.23,pixel);
            base=mix(base,mix(tint,vec3f(1.,.95,.86),.32)*light,cover*fade*step(.38*path,id));
        }
    }
    let sun=cloud(vec2f(p.x-.63*p.y,p.y*.52)*.81+.21*stone);
    let spots=smoothstep(.47,.67,sun+.08*n);
    return base*(.56+.31*path+.85*spots)*mix(vec3f(.82,.92,1.),vec3f(1.,.9,.73),spots);
}

/// Parcourt les rangées du sous-bois dans l'ordre du rayon. La quatrième
/// composante conserve la profondeur de la surface la plus proche.
fn grove(eye:vec3f,ray:vec3f,k:i32,bg:vec4f)->vec4f {
    let palm=k==29;
    let snow=k==28;
    let bamboo=k==24;
    let pink=k==23;
    let autumn=k==27;
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let time=u.fx.y;
    let warmth=select(vec3f(.82,.93,.91),vec3f(1.,.79,.58),pink||autumn);
    let mist=mix(warmth,tint,.32)*select(.95,.99,snow);
    let sun=length(q+vec2f(.238,-.118));
    let distance=eye.y/max(-ray.y,.0001);
    let soil=eye.xz+distance*ray.xz;
    var room=mix(bg,vec4f(mist,0.),.79*exp(-7.*abs(q.y)));
    if palm {
        let v=q+vec2f(.032*eye.x,.014*(eye.y-1.46));
        let grain=cloud(v*vec2f(37.,73.));
        for(var i=0;i<3;i++){
            let f=f32(i);
            let x=v.x*(4.7+1.6*f)+.027*eye.x*f+f*3.7;
            let hill=cloud(vec2f(x,9.+f));
            let ridge=.097-.051*f+.081*(hill-.5)+.049*sin(x)+.009*grain;
            let crest=smoothstep(ridge-.057,ridge,v.y);
            let shade=.57+.24*grain+.16*cos(x)+.24*crest;
            let sand=mix(vec3f(.98,.77,.57),vec3f(1.,.65,.29),f*.46)*shade;
            let dune=mix(sand,mist,.29-.09*f);
            room=mix(room,vec4f(dune,0.),1.-smoothstep(ridge-.004,ridge+.001,v.y));
        }
    }
    let bank=abs(soil.x+.51*sin(soil.y*.54))+.39*noise(soil*1.4);
    let lake=palm && q.y<0. && bank<2.1;
    let ripple=noise(soil*vec2f(2.,21.)+.51*time)-.5;
    let origin=select(eye,vec3f(eye.x,-eye.y,eye.z),lake);
    let view=select(ray,vec3f(ray.x+.033*ripple,-ray.y+.027*ripple,ray.z),lake);
    var hit=vec4f(0.,0.,0.,select(distance,200.,lake));
    var shadow=0.;
    let spacing=select(select(4.32,3.54,snow),1.53,bamboo);
    let stride=select(3.43,1.51,bamboo);
    let rows=select(8,16,bamboo);
    var dust=vec3f(0.);
    for(var i=0;i<rows;i++){
        let row=floor(eye.z/stride)+f32(i);
        let z=(row+.56)*stride;
        let d=(z-eye.z)/view.z;
        if d-3./view.z>hit.w {break;}
        let world=origin+view*d;
        let x=(world.x-sign(world.x)*min(abs(world.x),select(.16,1.46,bamboo)))/spacing;
        for(var j=0;j<2;j++){
            let cell=floor(x+.5)+f32(j)-1.;
            let seed=hash(vec2f(cell,row));
            let jitter=hash(vec2f(row,cell+31.));
            let offset=select(select(.16,.76,palm),1.46,bamboo);
            let broad=!palm && !bamboo && !snow;
            let root=vec3f(spacing*(cell+.5+select(.31,.43,broad)*(seed-.5))+sign(cell+.5)*offset,0.,z+stride*.69*(jitter-.5));
            let delta=soil-root.xz;
            let shadeFoot=vec2f(delta.x+.46*delta.y,delta.y*.24);
            shadow=max(shadow,exp(-dot(delta,delta)*2.)+.54*exp(-dot(shadeFoot,shadeFoot)*6.));
            let local=origin-root;
            let p=local+view*(-local.z/view.z);
            let h=select(select(select(4.64,5.87,snow),3.49,palm),9.,bamboo)*(.83+.38*jitter);
            if abs(p.x)>select(3.84,2.1,bamboo)*(1.+abs(q.x)) || p.y< -abs(q.y)*3. || p.y>h*1.3+abs(q.y)*3. {continue;}
            let age=hash(vec2f(cell+53.,row-8.));
            let radius=select(.125+.137*age,.066+.061*seed,bamboo);
            if p.y<.89+abs(q.y)*1.6 && !lake {
                // Les rochers et les touffes dissimulent la jonction du tronc et du sol.
                for(var b=0;b<3;b++){
                    let id=fract(seed*37.+f32(b)*.618);
                    let angle=id*6.28;
                    let shift=vec3f(cos(angle),0.,sin(angle))*(.19+.61*jitter);
                    let r=(.17+.54*id)*select(1.,.61,bamboo);
                    let rock=snow || id<.32;
                    let kind=select(24,select(29,28,snow),rock);
                    hit=crown(hit,local,view,shift,vec3f(1.,.36+.42*jitter,.92)*r,kind,id);
                    if !rock {hit=fronds(hit,local,view,shift+vec3f(0.,r*.72,0.),r*.84,id,true);}
                }
            }
            let lean=vec3f(seed-.5,1.,jitter-.5)*vec3f(.29,1.,.21);
            let top=lean*h*select(.34+.16*age,1.,!broad);
            let bend=vec3f(seed-.5,0.,fract(seed*53.)-.5)*min(1.48,top.y*.78);
            hit=timber(hit,local,view,vec3f(0.),top,radius,radius*select(.61,.14,snow),k,seed);
            if !bamboo && p.y<.47+abs(q.y) {
                let flare=lean*.38+select(vec3f(0.),bend*(.38/top.y)*(1.-.38/top.y),broad);
                hit=timber(hit,local,view,vec3f(0.),flare,radius*1.49,radius*.75,k,seed);
            }
            if palm {
                hit=fronds(hit,local,view,top,h*.63,seed,false);
                hit=fronds(hit,local,view,top+vec3f(0.,.09,0.),h*.48,jitter,false);
                continue;
            }
            if p.y<h*.22-abs(q.y)*3. && !bamboo && !snow {continue;}
            for(var m=0;m<select(select(5,7,snow),3,bamboo);m++){
                let f=f32(m);
                let id=hash(vec2f(jitter*47.,f+seed*79.));
                if snow {
                    let foot=top*(.001+.128*f+.021*id);
                    hit=timber(hit,local,view,foot,foot+top*(.405-.019*f),h*(.272-.032*f+.013*id),0.,k,id);
                    continue;
                }
                let angle=seed*6.28+f*2.40+1.11*(id-.5);
                let axis=vec3f(cos(angle),0.,sin(angle));
                let wind=vec3f(.046*sin(time*1.1+z+angle),0.,0.);
                let level=.59+.084*f+.063*id;
                var base=top*level+bend*(1.-level)*level;
                var tip=base+h*(axis*(.45-.055*f-.15*id)+vec3f(0.,.29+.046*f+.131*id,0.));
                let size=h*vec3f(.383,.186,.357)*(.83+.31*id);
                if bamboo {
                    base=top*(.13+.16*f+.15*id);
                    tip=base+axis*.67+vec3f(0.,.39,0.);
                    hit=timber(hit,local,view,base,tip,.023,.007,k,id);
                    hit=fronds(hit,local,view,tip+wind,.75,id,true);
                    hit=fronds(hit,local,view,mix(tip,base,.46)+wind,.47,jitter,true);
                    continue;
                }
                let tangent=vec3f(axis.z,0.,-axis.x);
                let fork=mix(base,tip,.35+.21*id)+axis*(.22*age-.06)+tangent*(.23*(id-.5));
                hit=timber(hit,local,view,base,fork,radius*(.54+.12*id),.071,k,id);
                hit=timber(hit,local,view,fork,tip,.074,.016,k,id);
                let twig=fork+tangent*(.33+.47*id)+vec3f(0.,.42+.47*age,0.);
                hit=timber(hit,local,view,fork,twig,.048,.009,k,id);
                hit=crown(hit,local,view,twig+wind,size*.56,k,jitter);
                hit=crown(hit,local,view,tip+wind,size,k,id);
            }
        }
        if d>0. && d<hit.w && !palm && !bamboo {
            let cell=world.xy*1.61+vec2f(.31*sin(time*.78+row),select(.53,.14,k==22)*time);
            let seed=hash(cell+row*16.);
            let delta=fract(cell)-.25-.5*vec2f(seed,hash(cell+31.));
            let r=length(delta*select(vec2f(1.),vec2f(.79,1.45),pink||autumn));
            let radius=.021+.002*d;
            let mote=exp(-r*r/(radius*radius))+.13*exp(-17.*r);
            dust+=mix(tint,vec3f(1.),.25)*mote*step(.77,seed)*smoothstep(.2,2.,d)*(1.-smoothstep(14.,21.,d));
        }
    }
    let air=exp(-hit.w*hit.w*select(.0017+.0081*u.b.y,.0013+.0038*u.b.y,palm));
    let fade=1.-smoothstep(15.,22.,hit.w);
    if hit.w==distance && !lake && q.y<0. {
        var floor=forestFloor(soil,k,footprint(distance)*distance/eye.y);
        if palm {floor=vec3f(.86,.62,.34)*(.68+.55*noise(soil*34.));}
        floor*=1.-.56*min(1.,shadow);
        room=mix(room,vec4f(mix(mist,floor,air),0.),fade);
    } else {
        var surface=hit.rgb;
        if hit.z<0. {surface=treeBark(hit,origin,view,k);}
        let color=surface*mix(vec3f(1.),tint,.21);
        room=mix(room,vec4f(mix(mist,color,air),0.),fade);
    }
    if lake {
        let water=vec3f(.018,.39,.39)+tint*(.16+.31*ripple+.18*smoothstep(1.48,2.1,bank));
        room=mix(room,vec4f(mix(water,room.rgb,u.b.w*(.73+.32*ripple)),0.),1.-smoothstep(10.,21.,distance));
    }
    let x=q.x+.54*q.y+.049*eye.x;
    let shafts=.59*noise(vec2f(x*23.,u.fx.w))+.41*noise(vec2f(x*86.,u.fx.w));
    room+=vec4f(warmth*shafts*shafts*exp(-4.2*sun)*u.b.y*select(1.14,.19,palm)+dust,0.);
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
        let depth=9.+6.2*f;
        let shift=.56*atan(eye.z/depth);
        let x=q.x*(1.-shift)+eye.x/depth;
        let y=q.y*(1.-shift)+(eye.y-1.46)/depth;
        let ridge=select(.13*sqrt(x*x+.032),.0,i==3);
        let coord=.5+x*select(.52,-.43,i%2==0)+.086*sin(f*3.62);
        let height=select(.87,.64,i<2);
        let erosion=cloud(vec2f(x*39.,y*16.));
        let v=(y-ridge+.38-.12*f+.026*(erosion-.5))/height+.56;
        let peak=specimen(select(11,10,i>=2),vec2f(1.-abs(fract(coord*.5)*2.-1.),max(.025,v)),footprint(1.)/height);
        let air=exp(-f*(.091+.18*u.b.y));
        let shade=mix(vec3f(.097,.21,.23),vec3f(.86,.91,.98),f*.333)*(.62+.79*erosion);
        room=plantOver(room,peak,shade*mix(vec3f(1.),tint,.29),mist,air,1.);
    }
    if !falls {
        let v=q*(1.-.44*atan(eye.z*.061))+vec2f(.049*eye.x,.073*(eye.y-1.46));
        let valleyFloor=exp(-7.*abs(v.y+.21));
        room+=vec4f(mist*.42*valleyFloor*u.b.y,0.);
        for(var i=0;i<3;i++){
            let f=f32(i);
            let shore=abs(v.x+.046*sin(v.y*17.)+.046*(noise(v*51.)-.5));
            let coord=v.x*(16.-f*2.7)+eye.x*f*.94+f*1.7;
            let h=v.y+.28+.054*f-.46*sqrt(v.x*v.x+.016)+.03*noise(vec2f(v.x*12.,f));
            let height=.11+.077*f;
            let ground=1.-smoothstep(.0,.053,h);
            let brush=cloud(vec2f(coord*11.,h*67.));
            if i==0 && v.y<-.205 {
                let p=eye.xz+eye.y*ray.xz/max(-ray.y,.01);
                let ripple=noise(p*vec2f(9.5,51.)+time*.51);
                let lake=vec3f(.086,.46,.54)*(.42+.57*ripple)+.24*mist*exp(-7.*abs(v.x));
                room=mix(room,vec4f(lake,0.),smoothstep(.205,.246,-v.y));
            }
            let edge=smoothstep(.102,.116,shore+.52*(v.y+.21));
            room=mix(room,vec4f(vec3f(.08,.174,.19)*(.26+1.24*brush+.51*exp(-7.*abs(h))),0.),ground*edge);
            let depth=11.-f*3.1;
            let density=16.-f*2.7;
            let slopeX=eye.x+q.x*(depth-2.7*atan(eye.z*.24));
            let id=floor(slopeX*density/depth+f*1.7);
            let x=(id+.5-f*1.7)*depth/density;
            if abs(x)/depth<.17+.04*f {continue;}
            let age=hash(vec2f(id,f));
            let y=1.46-depth*(.329+.069*f)+.38*abs(x)+.21*age;
            let root=vec3f(x,y,depth);
            let size=height*depth*(.79+.51*age);
            let origin=vec3f(eye.xy,2.7*atan(eye.z*.24));
            var tree=vec4f(0.,0.,0.,100.);
            for(var j=0;j<4;j++){
                let level=f32(j);
                let foot=root+vec3f((age-.5)*level*.057,level*size*.19,0.);
                tree=timber(tree,origin,ray,foot,foot+vec3f(0.,size*(.56-.036*level),0.),depth/density*(.72-.116*level),0.,25,age);
            }
            if tree.w<100. {room=vec4f(mix(tree.rgb,mist,.088*(2.-f)),0.);}
        }
        return room;
    }
    let pos=q*(1.-.53*atan(eye.z*.086))+vec2f(.086*eye.x,(eye.y-1.46)*.086);
    let stream=vec2f(pos.x*1.91+.49,pos.y*1.9+.5);
    let sprayHeight=sign(stream.y)*sqrt(abs(stream.y));
    let flow=cloud(vec2f(stream.x*54.,sprayHeight*9.+time*3.3));
    let thread=noise(vec2f(stream.x*192.+.86*flow,stream.y*8.+time*6.));
    let water=specimen(14,stream+vec2f(.013*flow,.015*flow),footprint(1.)*1.72);
    room=plantOver(room,water,mix(tint,vec3f(1.),.61)*(.46+.62*flow+.56*thread),mist,.95,1.);
    let side=abs(pos.x)+.051*cloud(pos*10.);
    let wall=specimen(11,vec2f(clamp(side*.81+.21,.03,.976),max(.018,.34+pos.y*.91)),footprint(1.));
    let moss=smoothstep(.523,.712,cloud(pos*19.)+.11*noise(pos*116.));
    room=plantOver(room,wall,mix(vec3f(.51,.56,.58),vec3f(.29,.81,.29),moss)*(.64+.82*noise(pos*161.)),mist,.93,smoothstep(.13,.21,side));
    let foam=cloud(pos*vec2f(11.,6.)+vec2f(0.,-.63*time));
    let spray=exp(-6.*length((pos+vec2f(0.,.25))*vec2f(1.,2.1)));
    let p=eye.xz+eye.y*ray.xz/max(-ray.y,.01);
    let pool=noise(p*vec2f(5.7,29.)+vec2f(0.,time*1.82));
    room=mix(room,vec4f(vec3f(.021,.25,.29)+tint*(.028+.32*pool+.25*flow*exp(-6.*abs(pos.x))),0.),1.-smoothstep(-.24,-.194,pos.y+.017*pool));
    room=mix(room,vec4f(mix(tint,vec3f(1.),.5),0.),spray*(.21+.85*foam));
    var rocks=vec4f(0.,0.,0.,100.);
    let origin=vec3f(eye.xy,3.*atan(eye.z/4.));
    for(var i=0;i<8;i++){
        let f=f32(i);
        let seed=hash(vec2f(f,16.));
        let sideX=select(-1.,1.,i%2==0)*(1.53+.82*seed+.26*f);
        let boulder=vec3f(sideX,-.21,3.8+.68*f);
        let size=vec3f(.81,.44,.74)*(.69+.53*seed);
        rocks=crown(rocks,origin,ray,boulder,size,29,seed);
        rocks=crown(rocks,origin,ray,boulder+vec3f(.17,.41,.13),size*.83,24,seed);
        rocks=fronds(rocks,origin,ray,boulder+vec3f(.04,.69,.08),.53,seed,true);
    }
    if rocks.w<100. {room=vec4f(rocks.rgb,0.);}
    let haze=cloud(pos*vec2f(21.,41.)-vec2f(time*.21,time));
    room+=vec4f(tint*spray*haze*.54,0.);
    return room;
}

/// Projection du paysage avant la végétation de premier plan.
fn plantBackground(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    return landscape(ray.xy/ray.z+.012*eye.xy,k);
}

/// Pente des vagues au point où le rayon touche l'eau. On filtre d'abord les rides fines.
fn swellAt(p:vec2f,d:f32)->vec2f {
    let t=u.fx.y;
    let q=p*vec2f(.66,1.52)+vec2f(.34,-.81)*t;
    let roll=noise(q);
    let ripples=q*3.1+vec2f(roll*3.,t*.74);
    let fine=1.-smoothstep(.012,.11,footprint(d));
    let wave=noise(ripples);
    let crest=noise(3.2*ripples+wave*2.7+t*.84);
    let slope=vec2f(noise(q*2.3+wave),wave)-.5;
    return (slope+vec2f(roll-.5,crest-.5)*fine*.84)*(1.-smoothstep(45.,160.,d));
}

/// Reflet du ciel à la surface de l'eau avec rides ancrées au sol.
fn reflectedSky(eye:vec3f,ray:vec3f)->vec2f {
    let v=ray.xy/ray.z;
    if v.y>=0. {return v;}
    let d=eye.y/max(.0001,-ray.y);
    let slope=swellAt(eye.xz+ray.xz*d,d);
    return vec2f(v.x,-v.y)+vec2f(.27,.53)*slope*min(-v.y,.34);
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
    let spike=exp(-125.*min(abs(at.x),abs(at.y))-15.*length(at));
    let flare=.21*exp(-r2*65.)+.064*exp(-r2*16.)+.48*spike*smoothstep(.047,.06,size);
    let color=mix(vec3f(.56,.75,1.),vec3f(1.,.79,.54),smoothstep(.38,.84,hash(grid-7.)));
    return color*step(1.-density,seed)*(core*1.6+flare)*(.79+.21*sin(73.*seed+u.fx.y*.67));
}

/// Gaz diffus et poussières opaques à des distances différentes du regard.
fn starCloud(p:vec2f,eye:vec3f,k:i32)->vec3f {
    let tint=u.tint.rgb;
    let drift=vec2f(eye.x,eye.y-1.46);
    var q=p;
    // Projection du disque incliné dans le plan de la galaxie.
    if k==4 {
        let v=q-vec2f(.179,.081);
        q=vec2f(v.x+.43*v.y,(v.y-.43*v.x)*2.12)/max(.51,1.08+1.1*(v.y-.43*v.x));
    }
    let warp=cloud(q*4.6+u.fx.w);
    let fine=cloud(q*43.+warp*3.+.24*drift);
    let density=cloud(q*9.1+vec2f(warp*2.7,fine*.54)+.13*drift);
    let dust=smoothstep(.35,.68,density+.24*(fine-.5));
    let grain=cloud(q*155.+.71*drift);
    if k==4 {
        let r=length(q);
        let angle=2.*atan2(q.y,q.x+.00001)+5.7*log(.021+r);
        let arms=.5+.5*cos(angle+3.1*warp+1.6*fine);
        let spiral=exp(-4.7*r)*(.069+arms*arms)*(.13+1.41*dust+grain*grain);
        let clusters=starlight(q,183.,.5)+grain*grain*grain;
        let gas=mix(tint,vec3f(.67,.31,1.),smoothstep(.31,.82,fine));
        return (gas+clusters)*spiral+vec3f(1.,.78,.53)*(2.1*exp(-32.*r)+.42*exp(-11.*r));
    }
    let lane=q.y-.58*q.x+.15*(warp-.5)+.043;
    if k==35 {
        let band=exp(-7.8*abs(lane));
        let core=exp(-3.9*length(q-vec2f(-.17,-.073)));
        let split=smoothstep(.0,.046,abs(lane+.062*(density-.5)+.026*(fine-.5)));
        let stars=starlight(p,207.,.56)*1.12+vec3f(grain*grain*grain*2.);
        let light=mix(tint,vec3f(1.,.65,.4),core);
        return band*(.13*tint+(stars+light*(.32+core))*mix(.09,1.,split)*(.46+dust)*(.19+fine));
    }
    let fold=density+.43*warp+.21*fine+.085*grain-.898;
    let rim=exp(-16.*abs(fold))*(.21+fine*grain*1.84);
    let gas=mix(vec3f(.084,.28,.59),tint,smoothstep(.22,.78,warp));
    let glow=exp(-4.6*abs(q.y+.47*q.x-.13));
    let filaments=exp(-74.*abs(fold))*(.27+fine);
    return (.21+glow)*(gas*(.14+dust*.53+rim)+vec3f(1.,.43,.23)*(rim+filaments)*glow)*smoothstep(-.18,.0,fold);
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
    let beam=noise(vec2f(sun.x/max(.07,-sun.y)*18.,.09*t));
    sky+=warm*beam*radiance*.27*smoothstep(.0,.11,-sun.y);
    var room=distant(sky,.92-.64*max(disk,radiance));
    for(var i=4;i>=0;i--){
        let layer=floor((eye.z+1.)/5.)+f32(i);
        let z=4.+layer*5.-eye.z;
        let fade=smoothstep(.36,3.8,z)*(1.-smoothstep(19.,24.,z));
        if fade<=0. {continue;}
        let f=clamp((z-4.)*.2,0.,3.);
        let band=layer-4.*floor(layer*.25);
        let size=4.+5.*band;
        let at=(eye.xy+q*z-vec2f(0.,1.46))/size;
        let p=at*vec2f(2.6+band,4.2+band)+vec2f(.027*t+7.13*layer,16.3*layer);
        let n=cloud(p);
        let detail=cloud(p*4.3+vec2f(n*1.7,t*.017));
        let cotton=n+.24*detail+.029*noise(p*29.+detail);
        var height=at.y+.223-.054*band;
        if storm {height=-at.y+.13-.092*band;}
        if sunset&&band==1. {height=.224-at.y;}
        let cover=.37*(cotton-.555)-height;
        let edge=smoothstep(-.057,.029,cover)*fade;
        let silver=exp(-24.*abs(cover))*(.45+.7*detail);
        let shade=noise(p+vec2f(.21,.32)+.03*detail);
        let scattered=smoothstep(.24,.74,n)*(.32+.68*detail)*(.78+.44*shade);
        let shadow=select(vec3f(.085,.15,.29),vec3f(.15,.077,.16),sunset);
        var bank=mix(shadow,horizon,.064*f+scattered*.42)+warm*silver*(.46+2.27*radiance);
        bank+=warm*radiance*(.36+scattered)*exp(-6.*abs(cover));
        if storm {
            let flash=pow(max(0.,cos(.83*t+1.1)),74.)*(.52+.48*cos(t*18.));
            let back=exp(-6.*length(sun+vec2f(.47,.042)));
            bank=tint*(.033+.042*f+.46*scattered+.38*silver+back*(.75+2.6*flash)*detail);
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
    let sky=skyPoint(eye,vec3f(p,1.));
    let moon=sky-vec2f(.21,.153);
    let n=cloud(sky*6.+u.fx.w);
    var c=vec3f(.01,.017,.066)+tint*.19*exp(-7.*abs(p.y))+.6*starlight(p,92.,.061);
    for(var i=0;i<4;i++){
        let layer=floor(eye.z/8.)+1.+f32(i);
        let d=layer*8.-eye.z;
        let f=layer;
        let at=(eye.xy-vec2f(0.,1.46)+p*d)/16.;
        let fade=smoothstep(1.,9.,d)*(1.-smoothstep(23.,32.,d));
        let x=at.x+.013*t+.68*f+at.y*(.24-.48*p.x);
        let bend=sin(5.*x+.25*t)+.36*sin(13.*x-.18*t);
        let fold=x+.095*bend+.021*noise(vec2f(16.*x,t*.13));
        let y=at.y-.088-.047*sin(f*2.)-.08*bend-.022*sin(31.*fold+f);
        let threads=noise(vec2f(fold*118.,f+t*.17));
        let strands=noise(vec2f(fold*338.,f+.05*t));
        let ribbon=smoothstep(-.014,.016,y)*exp(-8.*abs(y))*(.17+threads*.68+strands*.19+n*.27);
        let shade=mix(tint,vec3f(.61,.19,.94),smoothstep(.014,.158,y));
        c+=fade*select(1.,.27,ocean)*(shade*ribbon*(.32+.79*noise(vec2f(15.*fold,f)))+.082*tint*exp(-53.*abs(y)));
    }
    if !ocean {
        let x=sky.x;
        let hill=cloud(vec2f(x*3.7,13.))+.046*noise(vec2f(x*112.,3.));
        let ridge=sky.y+.227-.212*hill;
        let rock=cloud(vec2f(x*37.+p.y*31.,p.y*18.));
        let snow=vec3f(.36,.51,.63)*smoothstep(.35,.68,rock)*exp(-26.*abs(ridge));
        let fog=exp(-19.*abs(p.y+.153));
        c=mix(vec3f(.01,.022,.053)+snow,c,smoothstep(-.002,.003,ridge))+tint*.13*fog;
        for(var i=1;i<=3;i++){
            let layer=floor(eye.z/5.)+f32(i);
            let d=layer*5.-eye.z;
            let at=eye.xy+p*d;
            let ridgeNoise=cloud(vec2f(at.x*.59,layer));
            let shore=at.y+.64-1.6*ridgeNoise+.082*noise(vec2f(at.x*14.,layer));
            let fade=smoothstep(.71,4.,d)*(1.-smoothstep(10.,15.,d));
            let peak=vec3f(.013,.029,.06)*ridgeNoise+tint*.16*exp(-7.*abs(shore));
            c=mix(c,peak,fade*(1.-smoothstep(-.033,.033,shore)));
        }
    } else {
        let belt=sky.y+.28*sky.x-.19+.12*(n-.5);
        let dust=cloud(sky*29.+n);
        c+=mix(tint,vec3f(.94,.49,.79),n)*exp(-11.*abs(belt))*(.12+1.12*dust*dust);
        c+=vec3f(.41,.21,.33)*exp(-17.*p.y);
        let r=length(moon);
        let disk=1.-smoothstep(.042,.042+footprint(1.)*2.,r);
        c+=vec3f(.83,.94,1.)*(disk*(1.15-.84*cloud(moon*67.))+.49*exp(-12.*r));
        if water {
            let at=eye.xz+ray.xz*eye.y/max(.0001,-ray.y);
            let ripples=noise(at*vec2f(3.,5.)+vec2f(.31,-.77)*t);
            let path=exp(-abs(moon.x)*22.)*smoothstep(.51,.91,ripples);
            return vec4f(vec3f(.006,.028,.058)+u.b.w*(c*(.27+.79*ripples)+tint*path*1.54),0.);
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
    let prominences=exp(-116.*abs(edge-.013*corona))*smoothstep(.42,.88,noise(dir*12.+.043*t));
    let light=tint*(rays+aureole)+vec3f(1.,.92,.76)*(pearl+exp(-310.*abs(edge)))+vec3f(1.,.31,.069)*prominences;
    let mask=smoothstep(-footprint(1.),footprint(1.),edge);
    return mix(vec4f(.005,.007,.015,0.),distant(sky*.5+light,.92),mask);
}

/// Le rayon coupe la sphère et le plan des anneaux. Le plus proche occulte l'autre.
fn planet(p:vec2f,eye:vec3f,sky:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let axis=normalize(vec3f(-.294,.956,-.28));
    let sun=normalize(vec3f(-.82,.57,-.39));
    let camera=orbitEye(eye)/3.62;
    let center=vec3f(.161,.082,1.)*7.18-camera;
    let ray=normalize(vec3f(p,1.));
    let along=dot(center,ray);
    let offset=ray*along-center;
    let r=length(offset);
    let px=footprint(along);
    let hit=along-sqrt(max(.0,1.-r*r));
    let normal=normalize(hit*ray-center);
    let diffuse=smoothstep(-.19,1.,dot(normal,sun));
    let latitude=dot(normal,axis);
    let n=cloud(vec2f(normal.x*2.+u.fx.y*.063,latitude*12.));
    let stripe=noise(vec2f(latitude*41.+.62*n,12.));
    let bands=mix(tint*.55,vec3f(1.,.9,.76),.69*n+.31*stripe);
    let atmosphere=tint*.49*exp(-18.*abs(1.-r))*diffuse;
    let shade=bands*(.062+1.27*diffuse)+atmosphere;
    let slant=dot(ray,axis);
    let t=dot(center,axis)/min(-.001,slant);
    let orbit=ray*t-center;
    let radius=length(orbit);
    let width=px*mix(1.,3.2,abs(orbit.z)/max(radius,.001));
    let rings=smoothstep(1.24,1.24+width,radius)*(1.-smoothstep(2.15-width,2.15,radius));
    let gap=smoothstep(.006,.026+width,abs(radius-1.837));
    let grain=mix(noise(vec2f(radius*52.,1.)),.5,smoothstep(.011,.051,width));
    let depth=clamp(.54+.29*grain+.21*sin(radius*16.),0.,1.);
    let shadow=length(orbit-sun*min(0.,dot(orbit,sun)));
    let ringLight=.12+.92*smoothstep(.88,1.06,shadow);
    let mask=1.-smoothstep(1.-px,1.+px,r);
    let lit=mix(tint,vec3f(1.,.91,.79),.55)*ringLight*depth;
    let alpha=rings*gap*select(1.-mask,1.,t<hit);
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
        let depth=14.+6.*f;
        let v=p*(1.-orbitEye(eye).z/depth)-pos+dir*(phase-.27)*.88+(eye.xy-vec2f(0.,1.46))/depth;
        let x=dot(v,dir);
        let y=abs(dot(v,vec2f(-dir.y,dir.x)));
        let head=exp(-length(v)*136.)+.33*exp(-length(v)*39.);
        let width=.0011+footprint(1.)*.39;
        let trail=smoothstep(-width,.002,x)*exp(-abs(x)*13.)*(exp(-y/width)+.18*exp(-y*142.));
        let life=smoothstep(.0,.14,phase)*(1.-smoothstep(.52,.78,phase));
        c+=life*(vec3f(1.,.93,.84)*head+tint*trail)*(.82+1.22*seed);
    }
    let belt=p.y+.216;
    let mist=cloud(vec2f(p.x*4.+.31*eye.x,9.));
    return c+tint*(.27+.29*mist)*exp(-14.*abs(belt))+.13*vec3f(.92,.33,.31)*exp(-21.*abs(belt));
}

/// Limite la course vers les astres sans inverser le sens du travelling.
fn orbitEye(eye:vec3f)->vec3f {
    return vec3f(eye.x,eye.y-1.46,7.2*tanh(eye.z/8.));
}

/// Intersection avec le plan de référence des astres lointains.
fn skyPoint(eye:vec3f,ray:vec3f)->vec2f {
    let origin=orbitEye(eye);
    return (origin.xy+(36.-origin.z)*ray.xy/ray.z)/36.;
}

/// Étoiles et poussières traversées par la caméra entre les nébuleuses.
fn starField(eye:vec3f,ray:vec3f,p:vec2f,k:i32)->vec3f {
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let veil=cloud(p*4.5);
    let dark=k==3;
    var c=vec3f(.007,.012,.042)+starlight(q,109.,.092)+starlight(p,34.,.058)+tint*u.b.y*veil*.094;
    if dark {
        let halo=exp(-4.6*length(p-vec2f(.09,.26)));
        c=vec3f(.003,.005,.014)+tint*halo*(.02+.26*veil*veil)*(.75+u.b.y);
    }
    for(var i=1;i<=5;i++){
        let layer=floor(eye.z/4.)+f32(i);
        let z=layer*4.-eye.z;
        let at=eye.xy+q*z+layer*47.;
        let fade=smoothstep(.57,3.8,z)*(1.-smoothstep(15.,20.,z));
        let stars=starlight(at,2.4,select(.061,.035,dark));
        let n=cloud(at*.33+.14*veil);
        let gas=smoothstep(.41,.9,n)*n*(.5+u.b.y);
        let glow=select(.13,.083,dark);
        c+=fade*(stars*select(.98,.38,dark)+tint*glow*gas);
    }
    return c;
}

/// Passage des astres devant les étoiles du fond.
fn cosmos(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let p=skyPoint(eye,ray);
    let q=ray.xy/ray.z;
    var c=starField(eye,ray,p,k);
    switch k {
        case 34: {return eclipse(p,c);}
        case 36: {
            c+=meteors(q,eye);
            for(var i=1;i<=3;i++){
                let layer=floor(eye.z/8.)+f32(i);
                let d=layer*8.-eye.z;
                let at=eye.xy+q*d;
                let fade=smoothstep(3.,8.,d)*(1.-smoothstep(16.,24.,d));
                let ridge=at.y+2.6-2.1*cloud(vec2f(at.x*.46,layer))+.16*noise(vec2f(at.x*6.,layer));
                let rock=vec3f(.016,.029,.057)*(.12+d*.041);
                c=mix(c,rock,fade*(1.-smoothstep(-.032,.032,ridge)));
            }
        }
        case 37: {return planet(q,eye,c);}
        default: {}
    }
    return distant(c,.93);
}

/// Amplitude du drapé, des vagues métalliques ou des plis verticaux.
fn folds(p:vec2f,t:f32,k:i32)->f32 {
    if k==49 {
        let u0=p.x+.22*sin(.92*p.y+.7*p.x+t);
        return .43*sin(3.1*u0+t)+.16*sin(7.*u0+.23*p.y)+.066*cos(12.1*u0+.71*t);
    }
    let h=p.y+.52*sin(.87*p.x+t)+.31*cos(1.63*p.x-.36*p.y-t);
    if k==45 {
        let q=p+.59*vec2f(sin(p.y*1.14+t),cos(p.x*1.36-t));
        return .34*sin(q.x+1.93*q.y)+.19*sin(2.35*q.x-.69*q.y)+.13*cos(3.78*q.y+sin(q.x+t));
    }
    return .39*sin(2.7*h+.53*p.x)+.102*sin(5.3*h+.71*p.x+.63*t)+.18*cos(p.x*.8+h);
}

/// Surface en relief, éclairée par deux diffuseurs et des reflets rasants.
fn drapery(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y*.27;
    let q=ray.xy/ray.z;
    // Le débattement reste devant le tissu même lors des longues traversées.
    let z=5.1-2.85*tanh(eye.z*.25);
    let at=eye.xy-vec2f(0.,1.46)+.17*vec2f(.32,1.)*eye.z;
    var depth=z-.86;
    let stepSize=1./(1.+2.35*length(q));
    for(var i=0;i<16;i++){
        let delta=z+folds(at+depth*q,t,k)-depth;
        if delta<.001 {break;}
        depth+=delta*stepSize;
    }
    let p=at+depth*q;
    let e=vec2f(.008,0.);
    let normal=normalize(vec3f(folds(p+e,t,k)-folds(p-e,t,k),folds(p+e.yx,t,k)-folds(p-e.yx,t,k),-2.*e.x));
    let beam=reflect(normalize(ray),normal);
    let strip=abs(beam.y+.36*beam.x-.42);
    let gloss=exp(-6.*strip)+.74*exp(-23.*abs(beam.x-.71));
    let glow=pow(1.-saturate(-dot(normalize(ray),normal)),3.);
    let fiber=select(p.y+.17*sin(p.x*2.+t),p.x+.22*sin(.92*p.y+.7*p.x+t),k==49);
    let weave=(noise(vec2f(fiber*142.,p.x+p.y))-.5)*(1.-smoothstep(.006,.026,footprint(depth)));
    var c=vec3f(0.);
    if k==45 {
        let rough=.065*cloud(p*4.+beam.xy);
        let sun=smoothstep(.15,.55,beam.y+rough);
        let horizon=exp(-24.*abs(beam.y+.26+rough));
        let brass=mix(vec3f(.061,.028,.012),tint,.29+.23*beam.z);
        c=brass*(.23+1.39*sun+.41*glow)+tint*.51*gloss+vec3f(1.,.86,.51)*(.7*horizon+.73*pow(gloss*.62,4.));
    } else if k==49 {
        let sparkle=noise(vec2f(fiber*39.,p.y*.024+t*.4));
        let pool=.38+.62*smoothstep(-1.61,1.42,p.y);
        let edge=pow(.5+.5*normal.x,3.);
        let warm=mix(vec3f(.35,.068,.23),tint,smoothstep(-.93,.74,p.y+sparkle));
        c=warm*(.22+.42*gloss+.96*edge+.23*glow+.25*weave)*pool*(.53+.9*sparkle);
        c+=tint*.25*exp(-2.*abs(p.y-1.42));
    } else {
        let lit=saturate(dot(normal,normalize(vec3f(-.19,.84,-.46))));
        let silk=mix(vec3f(.13,.043,.28),tint,.18+.78*lit);
        let sheen=.48*pow(abs(beam.y),5.)+.72*gloss+.41*glow;
        c=silk*(.36+.44*lit+.39*weave)+mix(tint,vec3f(1.,.84,.93),.24)*sheen;
    }
    return distant(c,.68);
}

/// Dalles en onyx et laiton, éclairées par les fentes entre les panneaux.
fn onyx(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let wall=(2.51-sign(ray.x)*eye.x)/max(.0001,abs(ray.x));
    let floorD=select(eye.y,3.8-eye.y,ray.y>0.)/max(.0001,abs(ray.y));
    let side=wall<floorD;
    let d=min(min(wall,floorD),48.);
    let p=eye+ray*d;
    let v=select(p.xz,p.yz,side)+vec2f(select(0.,3.4,side),select(0.,8.7,p.x<0. && side));
    let n=cloud(v*.77);
    let grain=cloud(v*vec2f(2.6,4.3)+n*2.);
    let branch=cloud(v*12.+grain*3.);
    let stone=cloud(v*.81+vec2f(n*1.52,grain*.38))+.12*grain+.039*branch;
    let seam=abs(stone-.59);
    let line=exp(-seam/(.005+footprint(d)*.39))*.91+.16*exp(-49.*seam);
    let angle=abs(fract(p.z*.29+.5)-.5);
    let strip=exp(-116.*angle)+.14*exp(-14.*angle);
    let joint=abs(abs(p.x)-2.36);
    let pools=exp(-1.6*joint);
    let gloss=.6*exp(-4.*abs(p.y-1.79))+.3*pools;
    let dark=vec3f(.053,.065,.093)*(.63+grain+gloss);
    var c=dark+tint*(line*(.24+.56*branch)+.085*exp(-116.*abs(grain-.38)));
    c+=tint*select(.66*exp(-69.*joint)+.52*pools*strip,strip*(.5+gloss),side);
    c+=vec3f(.24,.23,.21)*gloss*exp(-12.*abs(angle-.21));
    let air=exp(-d*(.03+.04*u.b.y));
    return distant(mix(.13*tint,c,air),.84-.68*air);
}

/// Intègre des volutes de densité variable le long du rayon, de l'avant vers le fond.
fn pigment(eye:vec3f,ray:vec3f)->vec4f {
    let t=.14*u.fx.y;
    let ink=u.tint.rgb;
    var through=1.;
    var c=vec3f(0.);
    let steps=select(19,12,u.options.x>0.);
    for(var i=0;i<steps;i++){
        let d=1.1+f32(i)*8./f32(steps);
        let p=eye+ray*d-vec3f(0.,1.46,0.);
        let drift=vec2f(.62*sin(p.y+.54*p.z+t),t+.48*cos(.8*p.x+.39*p.z));
        let v=p.xy*.79+p.z*vec2f(.27,.16)+drift;
        let n=cloud(v*.79+sin(p.z*.37));
        let plume=cloud(v*1.74+vec2f(3.12*n,2.4*n));
        let wisp=noise(v*12.+plume*5.);
        let dye=.57*n+.34*plume+.09*wisp;
        let density=smoothstep(.485,.675,dye)*.56;
        let surface=exp(-28.*abs(dye-.558));
        let color=mix(vec3f(.008,.013,.081),ink,surface*.84+.16*plume);
        c+=color*density*through;
        through*=1.-density;
        if through<.009 {break;}
    }
    let milk=mix(ink,vec3f(.74,.87,.94),.81);
    return distant(c+milk*through,.33+.5*through);
}

/// Incidence sur un pavé en verre ou sur un cristal octaédrique dans son repère local.
fn facetHit(o:vec3f,r:vec3f,prism:bool)->vec4f {
    var near=0.;
    var far=200.;
    var face=vec3f(0.);
    let count=select(3,4,prism);
    for(var j=0;j<count;j++){
        var n=vec3f(f32(j==0),f32(j==1),f32(j==2));
        if prism {n=vec3f(select(-1.,1.,j<2),select(-1.,1.,j%2==0),1.);}
        let v=dot(r,n);
        let speed=select(v,.00001,abs(v)<.00001);
        let a=(-sign(speed)-dot(o,n))/speed;
        if a>near {near=a;face=-sign(speed)*n;}
        far=min(far,a+2./abs(speed));
    }
    return vec4f(face,select(-1.,near,near<far && near>0.));
}

/// Anneaux à section ronde dans des plans inclinés, avec filet spéculaire et ombre intérieure.
fn hoops(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=.19*u.fx.y;
    let white=k==46;
    let tunnel=k==42;
    let q=ray.xy/ray.z;
    let halo=exp(-5.*length(q));
    var c=select(tint*(.033+.33*halo),tint*(.76+.31*halo),white);
    let at=eye.xy-vec2f(0.,1.46);
    let stepZ=select(1.76,.94,white);
    var through=.91;
    for(var i=13;i>=0;i--){
        let layer=floor(eye.z/stepZ)+1.+f32(i);
        let dz=layer*stepZ-eye.z;
        let seed=hash(vec2f(layer,22.));
        let phase=select(layer*.37+t*.27,seed*6.28+.26*t,k==50);
        let m=mat2x2f(cos(phase),sin(phase),-sin(phase),cos(phase));
        let offset=select(vec2f(0.),vec2f(1.86+.44*seed,.12),k==50);
        let o=m*at+offset;
        let r=m*ray.xy;
        let angle=select(select(.19,.084,tunnel),1.16*(seed-.5)+.36,k==50);
        let n=vec2f(sin(angle),cos(angle));
        let forward=dot(n,vec2f(r.x,ray.z));
        if forward<.07 {continue;}
        let d=(n.y*dz-n.x*o.x)/forward;
        if d<.04 {continue;}
        let pos=vec2f((o.x+r.x*d)/n.y,o.y+r.y*d);
        let p=pos*select(vec2f(1.),vec2f(.77,1.1),white);
        let phi=atan2(p.y,p.x+.00001);
        let size=select(select(2.07,1.81,white),.53+1.01*seed,k==50);
        let radius=length(p);
        let tube=select(select(.071,.23,white),.076+.058*seed,k==50);
        let a=(radius-size)/tube;
        let edge=abs(a)-1.;
        let px=footprint(d)/tube;
        let cover=1.-smoothstep(-px,px,edge);
        let fade=smoothstep(.03,1.24,dz)*(1.-smoothstep(8.,14.,dz/stepZ));
        let air=exp(-d*(.023+.083*u.b.y));
        let light=mix(tint,vec3f(1.,.89,.78),seed*.44);
        let gloss=sqrt(max(0.,1.-a*a));
        let rim=exp(-8.*abs(a+.43*sin(phi*2.+t)));
        var color=light*(.21+.53*gloss+.96*rim+.27*sin(phi*3.-t));
        var glow=.17*exp(-abs(edge)*.41);
        if tunnel {
            let beam=pow(abs(cos(12.*phi)),18.);
            color=light*(.46+.76*gloss+beam)+vec3f(.44*rim);
            glow+=.46*exp(-5.*abs(a-2.51))+beam*.19*exp(-.09*abs(a));
        } else if white {
            color=tint*(.62+.23*gloss-.16*a+.12*cos(phi)+.09*rim);
            glow=-.18*exp(-1.6*abs(edge));
        } else {
            color+=vec3f(.31,.43,.61)*pow(abs(cos(phi+.68*t)),8.);
            glow+=.32*exp(-5.*abs(a-1.62));
        }
        let weight=fade*air;
        c=mix(c,color,cover*weight)+tint*glow*weight;
        through*=1.-cover*weight*.76;
    }
    return distant(c,through);
}

/// Flocons d'or pris dans deux courants, bulles irisées et volumes taillés dans la lumière.
fn abstractScene(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    if k==44||k==45||k==49 {return drapery(eye,ray,k);}
    if k==47 {return onyx(eye,ray);}
    if k==51 {return pigment(eye,ray);}
    if k==42||k==46||k==50 {return hoops(eye,ray,k);}
    let tint=u.tint.rgb;
    let t=u.fx.y*.21;
    let q=ray.xy/ray.z;
    let v=q+.019*eye.xy;
    let n=cloud(v*4.+u.fx.w);
    let halo=exp(-4.3*length(v-vec2f(-.22,.24)));
    var c=tint*(.027+.14*n*n+.33*halo)+vec3f(.009,.013,.039);
    if k==41 {
        let arc=abs(v.y-.21*sin(4.*v.x+t)-.12*n+.055);
        c=tint*(.016+.23*halo+.64*exp(-12.*arc)*n);
    }
    if k==52 {
        let sun=length(v-vec2f(-.21,.09));
        c=mix(tint,vec3f(.31,.28,.81),smoothstep(-.31,.25,q.y))*(.36+.56*n+.29*halo);
        c+=vec3f(.51,.23,.092)*exp(-9.*abs(q.y+.13))+vec3f(.76,.54,.39)*exp(-13.*sun);
    }
    var through=.91;
    let at=eye.xy-vec2f(0.,1.46);
    for(var i=9;i>=0;i--){
        let layer=floor(eye.z/1.94)+f32(i)+1.;
        let dz=layer*1.94-eye.z;
        let d=dz/ray.z;
        let p=at+ray.xy*d;
        let seed=hash(vec2f(layer,22.));
        let fade=smoothstep(.38,2.1,dz)*(1.-smoothstep(12.,19.4,dz));
        let angle=seed*6.28+.17*t;
        let m=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
        let a=m*p;
        let px=footprint(d);
        let depth=fade*exp(-d*(.023+.083*u.b.y));
        let light=mix(tint,vec3f(.99,.88,.79),.54*seed);
        if k==41||k==52 {
            let gold=k==41;
            let cells=a*select(.54,3.8,gold)+vec2f(.19*sin(t+layer),t*.72);
            let xy=fract(cells)-.33-.34*vec2f(hash(cells),hash(cells+37.));
            let s=hash(cells+layer*18.);
            let size=select(.079+.23*s,.018+.043*s*s+.32*px,gold);
            let radius=length(xy)/size;
            if gold {
                let arc=abs(p.y-.87*sin(.83*p.x+t+layer*.47)+.41*sin(layer*.56+t));
                let beam=.27+1.26*exp(-2.9*arc);
                let blur=exp(-radius*radius)+.13*exp(-radius*.53);
                let gleam=exp(-127.*min(abs(xy.x),abs(xy.y))-19.*length(xy));
                let glow=blur*(.57+.43*sin(s*78.+t*4.))+.68*gleam*step(.91,s);
                c+=depth*light*(step(.53,s)*glow*beam*1.8+.078*exp(-8.*arc));
            } else if s>.68 && radius<1.04 {
                let normal=vec3f(xy/size,sqrt(max(0.,1.-radius*radius)));
                let lightDir=normalize(vec3f(-.57,.67,.43));
                let fresnel=pow(1.-normal.z,2.);
                let glint=pow(saturate(dot(normal,lightDir)),32.);
                let film=.5+.5*cos(vec3f(1.,1.22,1.53)*normal.z*9.+t);
                let rim=exp(-29.*abs(radius-.96));
                let sphere=film*(.09+.38*fresnel+.31*rim)+vec3f(.84*glint);
                c+=sphere*depth*(1.-smoothstep(.97,1.04,radius));
            }
        } else {
            let prism=k==48;
            let grid=a/3.2+seed;
            let id=hash(grid);
            if id<.38 {continue;}
            let center=(floor(grid)+.5-seed)*3.2;
            let phi=(id-.5)*2.1+.36*sin(t+layer);
            let spin=mat2x2f(cos(phi),sin(phi),-sin(phi),cos(phi));
            let o=m*at-center;
            let r=m*ray.xy;
            let origin=spin*vec2f(o.x,-dz);
            let dir=spin*vec2f(r.x,ray.z);
            let size=select(vec3f(.93,.53+.26*id,.113),vec3f(.96,1.24,.91),prism);
            let hit=facetHit(vec3f(origin.x,o.y,origin.y)/size,vec3f(dir.x,r.y,dir.y)/size,prism);
            if hit.w<0. {continue;}
            let pos=(vec3f(origin.x,o.y,origin.y)+hit.w*vec3f(dir.x,r.y,dir.y))/size;
            let norm=normalize(hit.xyz/size);
            let bounce=reflect(normalize(vec3f(dir.x,r.y,dir.y)),norm);
            let shine=exp(-9.*abs(bounce.x+.46*bounce.y-.13))+.61*exp(-17.*abs(pos.y+.52*pos.x+.21));
            let sides=select(1.-abs(pos),abs(pos),prism);
            let edge=min(max(sides.x,sides.y),min(max(sides.x,sides.z),max(sides.y,sides.z)));
            let seam=select(edge,min(sides.x,min(sides.y,sides.z)),prism);
            let rim=exp(-seam/(.017+px));
            let facet=mix(tint,vec3f(.56,.36,.95),saturate(.51+.37*pos.y+.29*bounce.x));
            let etched=select(0.,ornament(pos.xy*1.67)*.24,prism);
            let metal=select(light,vec3f(1.,.74,.31),prism);
            let shade=facet*(.21+.63*shine+.14*bounce.z+etched);
            let weight=depth*smoothstep(.62,1.87,length(center));
            c=mix(c,shade,weight*select(.59,.91,prism))+weight*rim*metal*(.69+.87*shine);
            through*=1.-weight*select(.35,.76,prism);
        }
    }
    return distant(c,through);
}

/// Les rides et leurs caustiques utilisent le même repère horizontal.
fn caustics(p:vec2f,t:f32,d:f32)->f32 {
    let v=p+vec2f(.13,-.11)*t;
    let swell=cloud(v*.72);
    let wave=noise(2.26*p+vec2f(-.19,.25)*t+2.6*swell);
    let ridges=abs(vec2f(wave,noise(v*3.47+wave))-.5);
    let line=exp(-19.*ridges.x)+.56*exp(-27.*ridges.y);
    return (.41*swell+line)*(1.-smoothstep(.017,.13,footprint(d)));
}

/// Rayons réfractés au plafond de l'eau, fonds ondulés et bulles en suspension.
fn underwater(eye:vec3f,ray:vec3f)->vec4f {
    let q=ray.xy/ray.z;
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let light=exp(-2.2*length(q-vec2f(-.19,.4)));
    let above=ray.y>0.;
    let d=select(eye.y,3.1-eye.y,above)/max(.0001,abs(ray.y));
    let at=eye.xz+ray.xz*d;
    let wave=caustics(at,t,d);
    let x=(q.x+.19)/(1.31-clamp(q.y,-1.,.92))+.041*eye.x;
    let shafts=cloud(vec2f(11.*x,t*.13+eye.z*.24));
    let beam=noise(vec2f(x*91.,t*.38))*.21+shafts;
    var c=vec3f(.002,.029,.084)+tint*(.06+light*(.33+beam*beam));
    if above {
        let surface=cloud(at*vec2f(1.,.6)+vec2f(.31,-.27)*t);
        let glint=smoothstep(.03,.34,q.y)*(.24+surface+wave*1.52);
        c+=mix(tint,vec3f(.81,1.,1.),.24*wave)*glint*light;
    } else {
        let sand=cloud(at*.86)+.14*noise(at*14.);
        let ripple=sin(at.y*17.+sand*5.+sin(at.x*2.));
        let floorLight=exp(-.19*d)*(.38+.81*beam*beam);
        c+=tint*floorLight*(sand+.071*ripple+.46*wave);
    }
    for(var i=1;i<=5;i++){
        let layer=floor(eye.z/2.5)+f32(i);
        let z=layer*2.5-eye.z;
        let fade=smoothstep(.65,2.4,z)*(1.-smoothstep(8.,12.5,z));
        let grid=(eye.xy+q*z)*2.1+vec2f(.19*sin(t+layer),-t*(.53+.22*sin(layer)))+layer*14.;
        let p=fract(grid)-.23-.54*vec2f(hash(grid+19.),hash(grid-8.));
        let seed=hash(grid);
        let r=length(p);
        let radius=.031+.049*hash(grid+21.);
        let bubble=exp(-abs(r-radius)/(.008+footprint(z)))*(.33+.25*sign(p.y));
        let glint=exp(-length(p-radius*vec2f(-.38,.67))*67.);
        c+=tint*(bubble+glint)*step(.95,seed)*fade*exp(-.15*z);
    }
    return distant(c,.64+.24*clamp(q.y,-1.,1.));
}

/// Une vitre solidaire de la caméra réfracte les lumières de rues à différentes distances.
fn rainyPane(eye:vec3f,q:vec2f)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let p=q+.061*eye.xy;
    var normal=vec2f(0.);
    var drops=0.;
    var shine=0.;
    for(var i=1;i<=3;i++){
        let f=f32(i);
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
        normal+=wet*at;
        shine+=wet*(rim+1.86*glint)+.21*trail*speed;
        drops+=wet*.18;
    }
    let dir=q-normal*.74;
    var c=vec3f(.012,.029,.08)+tint*.21*exp(-5.*abs(dir.y-.05));
    for(var i=1;i<=4;i++){
        let layer=floor(eye.z/6.)+f32(i);
        let d=layer*6.-eye.z;
        let fade=smoothstep(1.,6.,d)*(1.-smoothstep(17.,24.,d));
        let at=eye.xy+dir*d;
        let lights=at*vec2f(.93,.81)+.25*noise(at*.59)+layer*41.;
        let b=fract(lights)-.32-.36*vec2f(hash(lights-17.),hash(lights+19.));
        let color=mix(tint,vec3f(1.,.46,.17),hash(lights));
        let blur=1.-smoothstep(.11,.35,length(b));
        let halo=exp(-7.*length(b));
        c+=color*(blur+.45*halo)*hash(lights+74.)*fade*exp(-.36*abs(at.y));
    }
    return distant(c*(1.-2.4*drops)+tint*shine,.84-drops);
}

/// Un même horizon pour la rive et son reflet. Les rides lointaines se
/// fondent progressivement afin d'éviter le scintillement près de l'horizon.
fn seascape(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let sunset=k==55;
    let ice=k==56;
    let t=u.fx.y;
    let q=ray.xy/ray.z+vec2f(0.,.11*u.b.x);
    let water=q.y<0.;
    let d=eye.y/max(.0001,abs(q.y));
    let at=eye.xz+vec2f(q.x,1.)*d;
    var slope=vec2f(0.);
    if water&&!ice {slope=swellAt(at,d);}
    let amp=select(.075,.29,sunset)*smoothstep(.0,.13,abs(q.y));
    let s=vec2f(q.x,abs(q.y))+amp*vec2f(.47,1.)*slope;
    let far=skyPoint(eye,vec3f(s,1.));
    let sunX=select(.075,.187,sunset);
    let sun=length(s-vec2f(sunX,.116));
    let cloudbank=cloud(far*vec2f(4.,16.)+vec2f(.019*t,.0));
    let cirrus=cloud(far*vec2f(7.,32.)+.61*cloudbank+vec2f(.031*t,1.));
    let high=select(vec3f(.073,.21,.37),vec3f(.157,.071,.241),sunset);
    let low=select(vec3f(.94,.86,.72),vec3f(1.,.64,.23),sunset);
    var sky=mix(high,low,exp(-6.*abs(s.y-.02)));
    let bank=smoothstep(.33,.86,.69*cloudbank+.31*cirrus);
    sky+=tint*(.48*bank+.54*exp(-8.*sun));
    let disk=1.-smoothstep(.0,2.*footprint(1.),sun-select(.028,.057,sunset));
    sky+=vec3f(1.,.87,.63)*(disk+.97*exp(-19.*sun));
    if !sunset {
        for(var i=2;i>=0;i--){
            let f=f32(i);
            let origin=orbitEye(eye);
            let pos=s+(origin.xy-origin.z*s)/(21.+f*12.);
            let coord=abs(fract(.21+pos.x*.31+.09*f)*2.-1.);
            let y=select(.95+pos.y*1.7-.39*abs(pos.x)-.065*f,.89+pos.y*1.29-.72*abs(pos.x)-.074*f,ice);
            let peak=specimen(10,vec2f(coord,y),footprint(1.));
            let rock=mix(vec3f(.17,.26,.34),tint*.74,f*.5);
            let air=select(vec3f(.21,.26,.34),tint*.31,ice);
            sky=sky*(1.-peak.a)+peak.rgb*rock+air*(.34+.43*f)*peak.a;
        }
        // Les parois sont fixes de part et d'autre du chenal.
        if ice {
            let wall=(3.47-sign(s.x)*eye.x)/max(.001,abs(s.x));
            let p=vec2f(eye.z+wall,s.y*wall);
            let cut=cloud(p*vec2f(.63,.39)+p.y*.19);
            let crack=cloud(p*vec2f(2.81,1.18)+vec2f(p.y*.72,cut*2.));
            let lip=1.38+2.7*cut+.84*crack;
            let crest=.81*exp(-2.2*abs(lip-p.y));
            let split=exp(-54.*abs(cut+.21*crack-.65));
            let iceLight=tint*(.073+.45*cut+.28*crack)+vec3f(.58,.78,.85)*(crest+.27*split);
            let fog=exp(-wall*.036);
            sky=mix(sky,iceLight,1.2*fog*(1.-smoothstep(lip,lip+.071,p.y)));
        } else {
            for(var i=3;i>=1;i--){
                let layer=floor(eye.z/7.)+f32(i);
                let z=layer*7.-eye.z;
                let x=eye.x+s.x*z;
                let edge=cloud(vec2f(.87*x,layer));
                let shore=edge*(.24+.19*abs(x));
                let fade=smoothstep(.71,7.,z)*(1.-smoothstep(14.,21.,z));
                let h=s.y*z-shore;
                let coord=x*1.91+.34*edge+layer*31.;
                let size=.36+1.09*hash(vec2f(coord,0.));
                let tree=specimen(12,vec2f(fract(coord)*.76+.12,(h+.16)/size),footprint(z)*1.91);
                let shoreColor=tint*(.037+.083*edge+.0031*z);
                sky=mix(sky,shoreColor,fade*(1.-smoothstep(-.032,.032,h)));
                sky=sky*(1.-tree.a*fade)+tree.rgb*.34*fade;
            }
        }
        sky+=tint*.34*exp(-38.*abs(s.y));
    }
    if !water {return distant(sky,.84-.49*disk);}
    if ice {
        let grain=cloud(at*1.16);
        let vein=abs(cloud(at*.89+.24*grain)-.52);
        let frost=.14*grain+.23*exp(-89.*vein)+.11*noise(at*7.);
        return vec4f(sky*.42+tint*(.069+frost*(1.-smoothstep(15.,43.,d))),0.);
    }
    let path=exp(-abs(s.x-sunX)*select(32.,17.,sunset));
    let ripple=noise(at*vec2f(4.,7.)-t*1.31);
    let glint=path*smoothstep(.49,.85,ripple)*(1.-smoothstep(17.,51.,d));
    let reflection=sky*(.93+.49*slope.y+.13*ripple)+low*glint*1.53;
    return vec4f(reflection*u.b.w+tint*.046,0.);
}

/// Distance à la voûte, mesurée depuis l'intérieur du passage.
fn caveDistance(p:vec3f)->f32 {
    let v=p.xy-vec2f(.28*sin(.67*p.z),1.68);
    let at=2.1*v/max(.43,length(v))+vec2f(.69,.46)*p.z;
    let rock=.72*noise(at)+.28*noise(at*3.2);
    return 1.48+1.41*rock-length(v*vec2f(.87,1.));
}

/// Parcourt le tunnel jusqu'au premier relief et éclaire ses pans depuis l'ouverture.
fn deepCave(eye:vec3f,ray:vec3f)->vec4f {
    let tint=u.tint.rgb;
    let dir=normalize(ray);
    var d=.06;
    var glow=0.;
    let steps=select(28,18,u.options.x>0.);
    for(var i=0;i<steps;i++){
        let gap=caveDistance(eye+dir*d);
        glow=max(glow,exp(-4.3*abs(gap))*.64);
        if gap<.026 || d>22. {break;}
        d+=max(.039,gap*.68);
    }
    let p=eye+dir*d;
    let opening=tint*(.62+.53*exp(-4.*length(dir.xy)))+vec3f(.28,.21,.08);
    let air=exp(-d*(.023+.113*u.b.y));
    let at=vec2f(p.x+p.z*.61,p.y-p.z*.47);
    let rock=cloud(at*3.6);
    let grain=noise(at*22.+rock*2.)*noise(p.zy*8.6);
    let crack=exp(-41.*abs(rock+.29*grain-.61));
    let rim=smoothstep(.03,.49,caveDistance(p+vec3f(0.,0.,.57)));
    let wall=vec3f(.073,.092,.13)*rock+.57*tint*(.047+rim+glow*.23)*(.19+rock+grain+.42*crack);
    let shaft=exp(-3.3*abs(dir.x+.41*dir.y))*noise(vec2f(dir.x*29.+dir.y*12.,eye.z*.24));
    let color=mix(tint*.41,wall,air)+tint*.19*shaft;
    return mix(vec4f(color,0.),distant(opening,.8),smoothstep(14.,21.,d));
}

/// Plans atmosphériques, roche et îles suspendues dans le repère du projet.
fn lagoon(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    let tint=u.tint.rgb;
    let t=u.fx.y;
    let q=ray.xy/ray.z;
    if k==53 {return rainyPane(eye,q);}
    if k<=56 {return seascape(eye,ray,k);}
    if k==58 {return deepCave(eye,ray);}
    let n=cloud(skyPoint(eye,ray)*vec2f(4.,8.));
    let halo=exp(-4.*length(q+vec2f(.16,-.17)));
    let haze=vec3f(.57,.71,.83)+vec3f(.46,.29,.12)*halo;
    var room=distant(haze*(.59+.51*n),.86);
    if k==57 {room=distant(tint*(.27+.79*halo+.43*n),.87);}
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
            let at=p*vec2f(.27,.47)+vec2f(t*.057,layer);
            let smoke=cloud(at+stone*1.72);
            let silk=cloud(at*3.7+smoke*2.7+.047*t);
            let density=smoothstep(.31,.77,smoke+.32*(silk-.5));
            let light=exp(-.39*length(p-vec2f(-1.3,3.)));
            let rim=exp(-16.*abs(smoke+.16*silk-.61));
            let beam=noise(vec2f((p.x-.42*p.y)*2.,layer+t*.12));
            let color=mix(vec3f(.06,.069,.19),tint,stone*.74)+vec3f(1.,.61,.39)*light*(.4+rim+beam);
            room=mix(room,vec4f(color,0.),density*fade*(.21+.84*mist));
        } else {
            let lane=p.x/6.+.125*(hash(vec2f(layer,19.))-.5);
            let seed=hash(vec2f(lane,layer));
            let x=(fract(lane)-.5)*6.;
            let h=p.y-1.28-1.83*sin(layer*47.+seed*4.)-1.5*(seed-.5)-.085*sin(t*.71+layer);
            let r=.86+.83*seed;
            // Limiter les tests au cylindre englobant, en unités de rayon.
            let origin=vec3f(x,h,0.)/r;
            let dir=vec3f(q,1.);
            let px=edge/r;
            let a=dot(dir.xz,dir.xz);
            let delta=1.36*a-origin.x*origin.x;
            if delta<0. || origin.y>1.46+abs(q.y) || origin.y< -3.1-abs(q.y) {continue;}
            // Chaque facette coupe l'intervalle de visibilité du rayon.
            var hit=max(-dz/r,-1.23);
            var far=1.23;
            var normal=vec3f(0.,1.,0.);
            for(var j=-1;j<12;j++){
                let f=f32(j);
                let angle=.5236*f+seed*3.;
                let cut=hash(vec2f(layer,f)+seed*13.);
                let lean=.54+.25*cut+.084*sin(3.*angle);
                let n=select(vec3f(cos(angle),-lean,sin(angle)),vec3f(0.,1.,0.),j<0);
                let radius=select(.79+.22*hash(vec2f(f,layer)-seed*31.),0.,j<0);
                let slope=dot(n,dir);
                let w=radius-dot(n,origin);
                if slope<0. {
                    let z=w/min(-.00001,slope);
                    if z>hit {normal=n;hit=z;}
                } else {far=min(far,w/max(.00001,slope));}
            }
            if hit<far+px {
                let v=origin+dir*hit;
                let at=v.xz*7.1+seed*47.;
                let ridge=cloud(at+v.y);
                let grain=noise(at*4.+ridge*2.);
                let strata=noise(vec2f(v.x+v.z,v.y)*vec2f(3.,21.)+ridge*2.);
                let wall=vec3f(.49,.39,.33)*(.13+.89*ridge)*(.21+.49*strata+.84*grain);
                let sun=normalize(vec3f(-.76,.49,.42));
                let shade=saturate(dot(normalize(normal),sun)+.29*grain);
                let moss=smoothstep(-.14,-.024,v.y+.093*(ridge-.5));
                let shadeTree=exp(-6.*length(v.xz-vec2f(.16,.041)));
                let turf=tint*(.32+.52*ridge+.37*grain-.35*shadeTree);
                let land=mix(wall,turf,moss)*(.46+.76*shade+.29*moss);
                let cover=smoothstep(-px,px,far-hit);
                room=mix(room,vec4f(mix(haze,land,mist),0.),cover*fade);
            }
            for(var j=0;j<3;j++){
                let f=f32(j);
                let pos=vec2f(.47-.38*f,.33-.29*f);
                if hit<pos.y && hit<far {continue;}
                let size=select(.35+.21*seed,.82+.48*seed,j==1);
                let uv=(origin.xy+q*pos.y-vec2f(pos.x,0.))/size+vec2f(.5,.061);
                let tree=specimen(select(0,12,seed>.66||j!=1),uv,px/size);
                room=plantOver(room,tree,vec3f(.89,1.,.72),haze,mist,fade);
            }
            if seed<.32 {continue;}
            let fall=origin.xy-.84*q;
            let spray=vec2f(fall.x-.51+.005*sin(fall.y*17.+t)+.01*fall.y*fall.y,fall.y);
            let drops=noise(spray*vec2f(161.,3.8)+vec2f(0.,t*3.6));
            let stream=(1.-smoothstep(.012,.036+.031*seed,abs(spray.x)))*smoothstep(-2.87,-.33,fall.y)*(1.-smoothstep(-.031,.0,fall.y));
            let water=mix(tint,vec3f(.79,.96,1.),.78);
            room=mix(room,vec4f(water,0.),stream*fade*mist*(.4+.6*drops)*select(1.,smoothstep(-.97,-.84,hit),hit<far));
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
    let r=length(box*vec2f(1.06,1.3));
    let phi=atan2(p.y,p.x+.00001);
    let star=abs(r-.41-.061*cos(12.*phi));
    let inlay=.41*exp(-99.*star)+.19*exp(-113.*abs(r-.524));
    let edgeFlower=exp(-92.*abs(corner-.098-.016*cos(8.*a)))+.46*exp(-67.*abs(corner-.048));
    let vine=exp(-126.*abs(border-.857-.045*sin(48.*min(box.x,box.y))));
    c+=foil*(inlay*select(.26,.64,gold)+.75*edgeFlower+.59*vine)*(1.-smoothstep(.007,.032,px));
    return c*(1.-.48*smoothstep(.925,1.,border));
}

/// Surélévation du papier au sortir de la reliure et courbure du bord libre.
fn leafBend(x:f32)->f32 {
    return .39*sin(x*3.14159)+.22*(1.-exp(-19.*x))-.09*x;
}

/// Le rayon traverse la courbure du feuillet, les tranches dorées puis le plat de cuir.
fn manuscript(eye:vec3f,ray:vec3f,gold:bool)->vec4f {
    let q=ray.xy/ray.z;
    let dist=6.9-3.35*tanh(eye.z*.26);
    let tint=u.tint.rgb;
    let offset=eye.xy-vec2f(0.,1.62);
    let tilt=.52;
    let slope=max(.28,1.-q.y*tilt);
    let extent=mix(vec2f(3.12,1.63),vec2f(3.76,3.54),smoothstep(.76,1.68,u.rect.w/u.rect.z));
    let base=(dist+tilt*offset.y)/slope;
    let at=q*base+offset;
    let leather=cloud(at*5.)+.25*noise(at*83.);
    let shadow=max(abs(at.x)-extent.x-.25,abs(at.y+.154)-extent.y-.19);
    let wood=noise(at*vec2f(2.4,39.)+noise(at*3.));
    var c=vec3f(.079,.029,.018)*(.66+wood)*(.34+.66*smoothstep(.11,.76,shadow));
    if shadow<.13 {
        let cover=select(vec3f(.26,.071,.024),vec3f(.014,.19,.16),gold);
        c=cover*(.46+.63*leather)+tint*.64*exp(-127.*abs(shadow-.068));
    }
    var d=base;
    for(var i=0;i<5;i++){
        let x=clamp(abs(offset.x+q.x*d)/extent.x,0.,1.);
        d=base-(.26+leafBend(x))/slope;
    }
    let p=(offset+q*d)/extent;
    let fold=abs(p.x);
    let uv=vec2f(fold*2.-1.,p.y);
    let edge=max(abs(uv.x),abs(uv.y));
    let px=footprint(d)*.61;
    let thick=1.-smoothstep(-px,px,shadow);
    let cut=fract(44.*(shadow+.088*sin(3.14*fold))+.13*noise(p*97.));
    let stack=mix(vec3f(.38,.19,.073),tint,.21+.52*cut)*(.74+.24*leather)*(.58+.42*smoothstep(-.16,-.01,shadow));
    c=mix(c,stack,thick);
    let alpha=1.-smoothstep(1.-px,1.+px,edge);
    if alpha>0. {
        let derivative=(leafBend(fold+.003)-leafBend(fold-.003))/.006;
        let normal=normalize(vec3f(-derivative*sign(p.x)/extent.x,tilt,-1.));
        let sheen=saturate(dot(normal,normalize(vec3f(-.51,.64,-.77))));
        let page=vellum(uv,gold,px)*(.58+.61*sheen);
        let light=exp(-5.*abs(reflect(normalize(ray),normal).x-.26));
        let gilt=select(.13,.41,gold)*(.16+.84*smoothstep(.65,.94,edge));
        let trough=1.-.75*exp(-24.*fold);
        c=mix(c,(page+tint*gilt*light)*trough,alpha);
    }
    let window=1.-smoothstep(.32,.76,length(p*vec2f(1.,.86)));
    return distant(c,window*.88);
}

/// Tranche, dos relié et bois de chaque couronne. L'intérieur est un cylindre creux.
fn bookPassage(eye:vec3f,ray:vec3f)->vec4f {
    let at=eye.xy-vec2f(0.,1.46);
    let tint=u.tint.rgb;
    let radial=max(.00001,length(ray.xy));
    let dir=ray.xy/radial;
    let b=dot(at,dir);
    let disc=dot(at,at)-b*b;
    let d=(-b+sqrt(max(0.,2.85*2.85-disc)))/radial;
    let glow=exp(-6.*length(ray.xy/ray.z));
    let v=at+ray.xy*d;
    var c=vec3f(.026,.013,.024)+.71*glow*tint;
    let wall=vec2f(atan2(v.y,v.x+.00001)*2.85,eye.z+ray.z*d);
    let panel=fract(wall.y*.4);
    let wood=vec3f(.33,.16,.076)*(.51+.6*noise(wall*vec2f(3.,41.)));
    let trim=tint*.74*exp(-73.*abs(panel-.19));
    c=mix(c,wood+trim,exp(-.094*d));
    var room=distant(c,.86);
    for(var i=10;i>=0;i--){
        let layer=floor(eye.z/2.5)+1.+f32(i);
        let dz=layer*2.5-eye.z;
        let pos=at+ray.xy*dz/ray.z;
        let r=length(pos);
        if r>2.91 || r<1.46 {continue;}
        let a=fract(atan2(pos.y,pos.x+.00001)/6.283185+layer*.061)*42.;
        let id=hash(vec2f(a,layer));
        let radius=1.94-.31*id;
        let h=(r-radius)/(2.85-radius);
        let edge=footprint(dz/ray.z);
        let band=abs(fract(a)-.5);
        let face=binding(vec2f(fract(a),h),id,edge*2.);
        let rim=exp(-93.*abs(h-.014))+.46*exp(-87.*abs(h-.977));
        let inner=(-b+sqrt(max(0.,radius*radius-disc)))/radial;
        let side=inner*ray.z-dz;
        let width=.34+.29*id;
        let pages=.57+.16*cos(183.*side)+.17*id;
        let cut=vec3f(.92,.68,.39)*pages*(1.-.74*smoothstep(.39,.49,band));
        let spine=face*(1.46+.33*sin(a*.15))+tint*.94*rim;
        let exposed=h<0. && side>0. && side<width;
        let color=select(spine,cut*(.41+.38*side/width),exposed);
        let mask=select(smoothstep(-edge,edge,h),1.,exposed);
        let fade=smoothstep(.021,.91,dz)*(1.-smoothstep(16.,27.5,dz));
        let air=exp(-dz*(.026+.059*u.b.y));
        room=mix(room,vec4f(mix(tint*.24,color,air),0.),mask*fade);
    }
    return room;
}

/// Feuillets soulevés par le vent ou collines pliées et découpées à différentes profondeurs.
fn paper(eye:vec3f,ray:vec3f,k:i32)->vec4f {
    if k==61||k==63 {return manuscript(eye,ray,k==63);}
    if k==62 {return bookPassage(eye,ray);}
    let tint=u.tint.rgb;
    let q=ray.xy/ray.z;
    let sky=q+eye.xy*.017;
    let sun=length(sky-vec2f(.18,.18));
    let glow=exp(-4.*length(sky-vec2f(-.19,.25)));
    var room=distant(vec3f(.029,.017,.024)+tint*(.096+.75*glow),.91);
    if k==64 {
        let c=mix(vec3f(.19,.39,.61),tint,smoothstep(.04,.41,.42-sky.y));
        room=distant(c+vec3f(1.,.56,.21)*(.51*exp(-9.*sun)+1.-smoothstep(.063,.066,sun)),.84);
    }
    for(var i=8;i>=0;i--){
        let layer=floor(eye.z/2.5)+f32(i)+1.;
        let dz=layer*2.5-eye.z;
        let d=dz/ray.z;
        let p=eye.xy+ray.xy*d;
        let pos=p-vec2f(0.,1.46);
        let seed=hash(vec2f(layer,27.));
        let fade=smoothstep(.57,2.8,dz)*(1.-smoothstep(14.,22.5,dz));
        let edge=footprint(d);
        let air=exp(-d*(.023+.085*u.b.y));
        if k==64 {
            let peaks=.5-abs(fract(.112*p.x+layer*.71)-.5);
            let slope=select(-1.,1.,fract(.112*p.x+layer*.71)>.5);
            let ridge=.22*sin(.79*p.x+layer)+.61*noise(vec2f(p.x*.62,layer))+peaks*(1.39+seed);
            let h=p.y-ridge+.42+.19*cos(layer)-.051*dz+.027*noise(p*26.);
            let dye=mix(vec3f(.045,.31,.38),tint,.11+.72*seed);
            let fiber=.16*noise(p*53.)+.09*noise(p*vec2f(79.,14.));
            let sheet=dye*(.72+.21*slope+fiber+.72*exp(-37.*abs(h)));
            let cut=(1.-smoothstep(-edge,edge,h))*smoothstep(2.1,3.7,d);
            room=mix(room,vec4f(mix(tint*.91,sheet,air),0.),cut*fade);
            room*=vec4f(vec3f(1.-.37*fade*exp(-9.*abs(h-.04))),1.);
        } else {
            let t=u.fx.y;
            let grid=pos/3.6+seed;
            let id=hash(grid);
            let theta=(id-.5)*3.7+.23*t;
            let m=mat2x2f(cos(theta),sin(theta),-sin(theta),cos(theta));
            let center=(floor(grid)+.5-seed)*3.6+vec2f(.47*(id-.5),.23*sin(t*.71+id*57.));
            let angle=(id-.5)*1.9+.38*sin(t*.68+layer);
            let spin=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
            let o=m*(eye.xy-vec2f(0.,1.46)-center);
            let r=m*ray.xy;
            let origin=spin*vec2f(o.x,-dz);
            let dir=spin*vec2f(r.x,ray.z);
            if dir.y<.14 || id<.27 {continue;}
            var dist=-origin.y/dir.y;
            for(var j=0;j<3;j++){
                let v=origin.x+dir.x*dist;
                let curl=.079*cos(v*4.6+layer+.69*t);
                dist=(curl-origin.y)/dir.y;
            }
            if dist<=0. {continue;}
            let uv=vec2f(origin.x+dir.x*dist,o.y+r.y*dist)/vec2f(.61,.84);
            let mask=1.-smoothstep(1.-edge,1.+edge,max(abs(uv.x),abs(uv.y)));
            let weight=fade*smoothstep(1.13,2.21,length(center))*mask*(1.-smoothstep(11.,21.,d));
            if weight>0. {
                let crease=sin(uv.x*2.81+layer+.69*t);
                let page=vellum(uv,false,edge)*(.87+.42*crease+.44*glow+.26*dir.y);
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

/// Spécialise les intersections à la compilation pour limiter le coût du premier affichage sous DX12.
fn wooded(pos:vec4f,k:i32)->vec4f {
    let v=project(pos);
    return illuminate(v,grove(v.eye,v.ray,k,plantBackground(v.eye,v.ray,k)));
}

/// Forêt enchantée.
@fragment fn plants(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,22);
}

/// Cerisiers en fleurs.
@fragment fn blossoms(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,23);
}

/// Bambouseraie.
@fragment fn canes(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,24);
}

/// Forêt d’automne.
@fragment fn woods(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,27);
}

/// Sapins enneigés.
@fragment fn firs(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,28);
}

/// Palmeraie.
@fragment fn oasis(@builtin(position) pos:vec4f)->@location(0) vec4f {
    return wooded(pos,29);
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
fn composite(pos:vec4f,k:i32)->vec4f {
    let original=textureLoad(source,vec2i(pos.xy),0);
    let uv=(pos.xy-u.rect.xy)/u.rect.zw;
    // Avec les entrées spécialisées, DX12 peut rejeter toute l'image si ces tests sont réunis par ||.
    if any(uv!=saturate(uv)) {return original;}
    if any(pos.xy<u.clip.xy) {return original;}
    if any(pos.xy>=u.clip.zw) {return original;}
    var opacity=u.fx.z;
    if u.options.y>0. {opacity*=1.-u.options.y*textureSampleLevel(protection,linear_filter,pos.xy/u.size.zw,0.).r;}
    if opacity<=0. {return original;}
    let base=encoded(original.rgb);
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

/// Pluie inclinée.
@fragment fn fxRain(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,0); }

/// Gouttes réfractantes.
@fragment fn fxGlass(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,1); }

/// Neige en profondeur.
@fragment fn fxSnow(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,2); }

/// Bancs de brume.
@fragment fn fxFog(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,3); }

/// Suspension de poussière.
@fragment fn fxDust(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,4); }

/// Scintillement stellaire.
@fragment fn fxStars(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,5); }

/// Rayons diffusés.
@fragment fn fxRays(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,6); }

/// Disques de défocalisation.
@fragment fn fxBokeh(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,7); }

/// Grain argentique.
@fragment fn fxGrain(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,8); }

/// Parasites télévisuels.
@fragment fn fxStaticTv(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,9); }

/// Bande VHS.
@fragment fn fxVhs(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,10); }

/// Décrochage numérique.
@fragment fn fxGlitch(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,11); }

/// Lucioles.
@fragment fn fxFireflies(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,12); }

/// Étoile filante.
@fragment fn fxMeteors(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,13); }

/// Feuilles en rotation.
@fragment fn fxLeaves(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,14); }

/// Fuite de lumière.
@fragment fn fxLeak(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,15); }

/// Aurores polaires.
@fragment fn fxAurora(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,16); }

/// Braises ascendantes.
@fragment fn fxEmbers(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,17); }

/// Mirage thermique.
@fragment fn fxHeat(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,18); }

/// Pellicule ancienne.
@fragment fn fxArchive(@builtin(position) pos:vec4f)->@location(0) vec4f { return composite(pos,19); }
