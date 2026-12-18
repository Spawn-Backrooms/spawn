// Project low-LOD atlas samples onto the original, textured surface. Positions use raw glTF axes.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <limits>
#include <numeric>
#include <stdexcept>
#include <vector>
using namespace std;
namespace fs=std::filesystem;
struct V {float x,y,z; float operator[](int i)const{return i==0?x:i==1?y:z;}};
struct UV {float u,v;};
V operator+(V a,V b){return {a.x+b.x,a.y+b.y,a.z+b.z};}
V operator-(V a,V b){return {a.x-b.x,a.y-b.y,a.z-b.z};}
V operator*(V a,float b){return {a.x*b,a.y*b,a.z*b};}
float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
V unit(V a){return a*(1.f/std::max(1e-15f,std::sqrt(dot(a,a))));}
V minv(V a,V b){return {min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
V maxv(V a,V b){return {max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};}
template<class T> vector<T> read(const fs::path&p){
 ifstream f(p,ios::binary|ios::ate);if(!f)throw runtime_error("Missing input "+p.filename().string());
 size_t s=f.tellg(); if(s%sizeof(T))throw runtime_error("Invalid array"); vector<T> a(s/sizeof(T));
 f.seekg(0);f.read(reinterpret_cast<char*>(a.data()),s);return a;
}
struct Triangle {array<uint32_t,3> id;V a,b,c,n,center,lo,hi;};
struct Branch {V lo,hi;int from,to,l=-1,r=-1;};
struct Witness {float d=1e30f;int triangle=-1;float u=0,v=0;};
struct Tree {
 vector<Triangle> tri;vector<int> order;vector<Branch> nodes;
 int build(int from,int to){
  V lo={1e20f,1e20f,1e20f},hi=lo*(-1.f);
  for(int i=from;i<to;i++){const auto&t=tri[order[i]];lo=minv(lo,t.lo);hi=maxv(hi,t.hi);}
  int ix=nodes.size();nodes.push_back({lo,hi,from,to});if(to-from<=8)return ix;
  V sides=hi-lo;int axis=sides.y>sides.x?1:0;if(sides.z>sides[axis])axis=2;
  int mid=(from+to)/2;nth_element(order.begin()+from,order.begin()+mid,order.begin()+to,[&](int a,int b){return tri[a].center[axis]<tri[b].center[axis];});
  int l=build(from,mid),r=build(mid,to);nodes[ix].l=l;nodes[ix].r=r;return ix;
 }
 static float lower(const Branch&b,V p){V q=maxv({0,0,0},maxv(b.lo-p,p-b.hi));return dot(q,q);}
 static void sample(const Triangle&t,int i,V point,Witness&w){
  V e=t.b-t.a,f=t.c-t.a,g=point-t.a;float ee=dot(e,e),ef=dot(e,f),ff=dot(f,f),ge=dot(g,e),gf=dot(g,f),den=ee*ff-ef*ef;
  float u=0,v=0;
  if(den>1e-22f){u=(ff*ge-ef*gf)/den;v=(ee*gf-ef*ge)/den;}
  if(den<1e-22f||u<0||v<0||u+v>1){
   float ue=clamp(ge/max(ee,1e-20f),0.f,1.f),vf=clamp(gf/max(ff,1e-20f),0.f,1.f);
   V bc=t.c-t.b;float s=clamp(dot(point-t.b,bc)/max(dot(bc,bc),1e-20f),0.f,1.f);
   V h=e*ue-g,k=f*vf-g,m=t.b+bc*s-point;
   float dh=dot(h,h),dk=dot(k,k),dm=dot(m,m);
   if(dh<=dk&&dh<=dm){u=ue;v=0;}else if(dk<=dm){u=0;v=vf;}else{u=1-s;v=s;}
  }
  V off=e*u+f*v-g;float score=dot(off,off);
  if(score<w.d)w={score,i,u,v};
 }
 void nearest(int ix,V p,V normal,Witness&w,bool align)const{
  const auto&b=nodes[ix];if(lower(b,p)>w.d)return;
  if(b.l<0){for(int j=b.from;j<b.to;j++){int i=order[j];if(!align||dot(normal,tri[i].n)>.12f)sample(tri[i],i,p,w);}return;}
  int l=b.l,r=b.r;if(lower(nodes[l],p)>lower(nodes[r],p))swap(l,r);
  nearest(l,p,normal,w,align);nearest(r,p,normal,w,align);
 }
};
int main(int argc,char** argv){
 if(argc!=5)return 2;fs::path dir=argv[1];int size=stoi(argv[2]),iw=stoi(argv[3]),ih=stoi(argv[4]);
 auto hp=read<V>(dir/"position");auto hi=read<uint32_t>(dir/"index");auto hu=read<UV>(dir/"uv");
 auto lp=read<V>(dir/"low-position");auto li=read<uint32_t>(dir/"low-index");auto lu=read<UV>(dir/"low-uv");auto texture=read<uint8_t>(dir/"source-rgb");
 if(texture.size()!=size_t(iw)*ih*3||hu.size()!=hp.size()||lu.size()!=lp.size())throw runtime_error("Dimension mismatch");
 Tree tree;
 for(size_t i=0;i<hi.size();i+=3){
  array<uint32_t,3> id={hi[i],hi[i+1],hi[i+2]};V a=hp.at(id[0]),b=hp.at(id[1]),c=hp.at(id[2]);V n=cross(b-a,c-a);
  if(dot(n,n)<1e-24f)continue;tree.tri.push_back({id,a,b,c,unit(n),(a+b+c)*(1.f/3),minv(a,minv(b,c)),maxv(a,maxv(b,c))});
 }
 tree.order.resize(tree.tri.size());iota(tree.order.begin(),tree.order.end(),0);tree.build(0,tree.tri.size());
 vector<uint8_t> rgba(size*size*4,0);
 for(size_t k=0;k<li.size();k+=3){
  unsigned ia=li[k],ib=li[k+1],ic=li[k+2];UV a=lu.at(ia),b=lu.at(ib),c=lu.at(ic);
  V pa=lp[ia],pb=lp[ib],pc=lp[ic],normal=unit(cross(pb-pa,pc-pa));
  float abx=b.u-a.u,aby=b.v-a.v,acx=c.u-a.u,acy=c.v-a.v,den=abx*acy-acx*aby;if(abs(den)<1e-12f)continue;
  int x0=max(0,int(floor(min({a.u,b.u,c.u})*size))),y0=max(0,int(floor(min({a.v,b.v,c.v})*size)));
  int x1=min(size-1,int(ceil(max({a.u,b.u,c.u})*size))),y1=min(size-1,int(ceil(max({a.v,b.v,c.v})*size)));
  for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
   float dx=(x+.5f)/size-a.u,dy=(y+.5f)/size-a.v,u=(dx*acy-dy*acx)/den,v=(abx*dy-aby*dx)/den;
   if(u<0||v<0||u+v>1)continue;V p=pa+(pb-pa)*u+(pc-pa)*v;
   Witness w;tree.nearest(0,p,normal,w,true);if(w.triangle<0)tree.nearest(0,p,normal,w,false);
   const auto&t=tree.tri[w.triangle];UV ta=hu[t.id[0]],tb=hu[t.id[1]],tc=hu[t.id[2]];
   float tu=(ta.u+(tb.u-ta.u)*w.u+(tc.u-ta.u)*w.v)*iw-.5f,tv=(ta.v+(tb.v-ta.v)*w.u+(tc.v-ta.v)*w.v)*ih-.5f;
   int sx=floor(tu),sy=floor(tv),off=(y*size+x)*4;float fx=tu-sx,fy=tv-sy;
   for(int ch=0;ch<3;ch++){float rgb=0;for(int j=0;j<2;j++)for(int h=0;h<2;h++){
    int xx=((sx+h)%iw+iw)%iw,yy=((sy+j)%ih+ih)%ih;rgb+=texture[(yy*iw+xx)*3+ch]*(h?fx:1-fx)*(j?fy:1-fy);
   }rgba[off+ch]=uint8_t(clamp(rgb,0.f,255.f)+.5f);}rgba[off+3]=255;
  }
 }
 ofstream out(dir/"baked-rgba",ios::binary);out.write(reinterpret_cast<const char*>(rgba.data()),rgba.size());
}
