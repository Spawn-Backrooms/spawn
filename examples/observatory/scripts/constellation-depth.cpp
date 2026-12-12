// Orthographic depth made from source triangles. Input coordinates are right, height, front.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <vector>

using namespace std;

struct Point {float x, y, z;};

int main() {
    unsigned width, vertices, indices;
    if (scanf("%u %u %u", &width, &vertices, &indices) != 3 || getchar() != '\n') return 1;
    vector<Point> points(vertices);
    vector<uint32_t> faces(indices);
    if (fread(points.data(),sizeof(Point),vertices,stdin)!=vertices ||
        fread(faces.data(),sizeof(uint32_t),indices,stdin)!=indices) return 2;
    vector<float> depth(width*width,-1);
    for (size_t t=0; t+2<faces.size(); t+=3) {
        const Point &a=points.at(faces[t]), &b=points.at(faces[t+1]), &c=points.at(faces[t+2]);
        float bx=b.x-a.x, by=b.y-a.y, cx=c.x-a.x, cy=c.y-a.y, det=bx*cy-cx*by;
        if (abs(det)<1e-9) continue;
        int x0=max(0,int(floor(min({a.x,b.x,c.x})))), x1=min(int(width)-1,int(ceil(max({a.x,b.x,c.x}))));
        int y0=max(0,int(floor(min({a.y,b.y,c.y})))), y1=min(int(width)-1,int(ceil(max({a.y,b.y,c.y}))));
        for (int y=y0;y<=y1;y++) for (int x=x0;x<=x1;x++) {
            float dx=x+.5f-a.x, dy=y+.5f-a.y, s=(dx*cy-dy*cx)/det, v=(bx*dy-by*dx)/det;
            if (v<0 || s<0 || v+s>1) continue;
            float z=(1-v-s)*a.z+s*b.z+v*c.z;
            depth[y*width+x]=max(depth[y*width+x],z);
        }
    }
    return fwrite(depth.data(),sizeof(float),depth.size(),stdout)!=depth.size();
}
