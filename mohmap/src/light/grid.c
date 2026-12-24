/*
===========================================================================
Copyright (C) 1999-2005 Id Software, Inc.

This file is part of Quake III Arena source code.

Quake III Arena source code is free software; you can redistribute it
and/or modify it under the terms of the GNU General Public License as
published by the Free Software Foundation; either version 2 of the License,
or (at your option) any later version.

Quake III Arena source code is distributed in the hope that it will be
useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with Foobar; if not, write to the Free Software
Foundation, Inc., 51 Franklin St, Fifth Floor, Boston, MA  02110-1301  USA
===========================================================================
*/
// light.c
/* grid.c -- what lights things that move: the sphere lights with a list of them for every leaf, and the light grid.
 * The records are from OpenMoHAA's GPL sources, the rules partly from OpenMapCompiler's entity.rs. */
#include "light.h"

#define LISTED		10.0
#define MAX_LISTED	60

typedef struct { float dist; int num; } near_t;
/* Equal distances stay in the order the C library of EA's compiler leaves them in: a quicksort around the middle element,
 * and picking the largest for 8 or fewer. */
static void SwapNear( near_t *a, near_t *b ) { near_t t = *a; *a = *b; *b = t; }
static void SortNear( near_t *l, int n ) {
	int i, lo, hi, m;
	if ( n <= 8 ) { for ( hi = n - 1 ; hi > 0 ; hi-- ) { for ( m = 0, i = 1 ; i <= hi ; i++ ) if ( l[i].dist > l[m].dist ) m = i; SwapNear( &l[m], &l[hi] ); } return; }
	SwapNear( &l[n / 2], &l[0] ); lo = 0; hi = n;
	while ( 1 ) { do lo++; while ( lo < n && l[lo].dist <= l[0].dist ); do hi--; while ( hi > 0 && l[hi].dist >= l[0].dist ); if ( hi < lo ) break; SwapNear( &l[lo], &l[hi] ); }
	SwapNear( &l[0], &l[hi] ); SortNear( l, hi ); if ( lo < n ) SortNear( l + lo, n - lo );
}
void EntityLights( void ) {
	int i, k, n; int *of = malloc( ( numLights + 1 ) * sizeof( int ) ); near_t *l = malloc( ( numLights + 1 ) * sizeof( near_t ) );
	numSphereLights = 0; for ( i = 0 ; i < numLights ; i++ ) { const elight_t *e = &lights[i]; dspherel_t *s; if ( !e->sphere ) continue; of[numSphereLights] = i; s = &dspherelights[numSphereLights++]; memset( s, 0, sizeof( *s ) ); VectorCopy( e->origin, s->origin ); VectorCopy( e->rawColor, s->color ); s->intensity = e->intensity; s->leaf = e->leaf; s->needs_trace = e->needsTrace; s->spot_light = e->spot; if ( e->spot ) { VectorCopy( e->normal, s->spot_dir ); if ( fabs( s->spot_dir[0] ) < 1e-6 ) s->spot_dir[0] = -0.0; s->spot_radiusbydistance = e->radiusByDist; } }
	numSphereLightVis = 0;
	for ( i = 0 ; i < numleafs ; i++ ) { const dleaf_t *f = &dleafs[i]; if ( f->cluster >= 0 ) { vec3_t c, d; float r; int sun = haveSun && SkyLeaf( i ); for ( k = 0 ; k < 3 ; k++ ) { c[k] = ( f->mins[k] + f->maxs[k] ) * 0.5; d[k] = ( f->maxs[k] - f->mins[k] ) * 0.5; } r = VectorLength( d );
			for ( n = 0, k = 0 ; k < numSphereLights ; k++ ) { const elight_t *e = &lights[of[k]]; float dist, gap; VectorSubtract( e->origin, c, d ); dist = VectorLength( d ); gap = dist - r; if ( gap > 0 && !( e->intensity * 7500 / ( gap * gap ) > LISTED ) ) continue; if ( ClusterSees( f->cluster, dleafs[e->leaf].cluster ) ) { l[n].dist = dist; l[n++].num = k; } }
			SortNear( l, n ); if ( sun ) dspherelightvis[numSphereLightVis++] = -2; for ( k = 0 ; k < n && k + sun < MAX_LISTED ; k++ ) dspherelightvis[numSphereLightVis++] = l[k].num; }
		dspherelightvis[numSphereLightVis++] = -1; }
	free( of ); free( l );
}

/* ---- the light grid: calculated at every 4th place (8th upwards), blended in between ---- */
#define GRID	32
static int step[3], gridLo[3], gridN[3], nodeN[3]; static short (*nodes)[3]; static byte *values; static short (*points)[3];
static void Node( int num ) {
	int at[3], i, k; vec3_t c, p, light; byte b[3]; at[2] = num % nodeN[2]; at[1] = num / nodeN[2] % nodeN[1]; at[0] = num / nodeN[2] / nodeN[1];
	for ( k = 0 ; k < 3 ; k++ ) c[k] = ( gridLo[k] + at[k] * step[k] ) * GRID + GRID / 2; VectorCopy( c, p );
	for ( i = 0 ; i <= 32 && PointInSolid( p ) ; i++ ) { if ( i == 32 ) { nodes[num][0] = -1; return; } for ( k = 0 ; k < 3 ; k++ ) { float d = 32.0 * ( i / 8 + 1 ) / 9; p[k] = c[k] + ( i >> k & 1 ? d : -d ); } }
	LightAround( p, LeafAt( p ), light ); VectorAdd( light, ambientColor, light ); ColorToBytes( light, b, 255 ); for ( k = 0 ; k < 3 ; k++ ) nodes[num][k] = b[k];
}
static void Column( int num ) {
	int x = num / gridN[1], y = num % gridN[1], z, i, k;
	for ( z = 0 ; z < gridN[2] ; z++ ) { float sum[3] = { 0, 0, 0 }, total = 0, f[3]; int lo[3]; short *out = points[num * gridN[2] + z]; const int q[3] = { x, y, z };
		for ( k = 0 ; k < 3 ; k++ ) { lo[k] = q[k] / step[k]; f[k] = lo[k] * step[k] + step[k] >= gridN[k] ? 0 : (float)( q[k] % step[k] ) / step[k]; }
		for ( i = 0 ; i < 8 ; i++ ) { float w = 1; int o[3]; const short *n; for ( k = 0 ; k < 3 ; k++ ) { o[k] = lo[k] + ( i >> k & 1 ); w *= i >> k & 1 ? f[k] : 1 - f[k]; } if ( w <= 0 || o[0] >= nodeN[0] || o[1] >= nodeN[1] || o[2] >= nodeN[2] ) continue; n = nodes[( o[0] * nodeN[1] + o[1] ) * nodeN[2] + o[2]]; if ( n[0] < 0 ) continue; for ( k = 0 ; k < 3 ; k++ ) sum[k] += w * n[k]; total += w; }
		if ( total <= 0 ) { out[0] = -1; continue; } if ( total < 0.99 ) for ( k = 0 ; k < 3 ; k++ ) sum[k] = sum[k] * ( 1.0 / total ); for ( k = 0 ; k < 3 ; k++ ) out[k] = sum[k]; }
}

/* ---- the palette: Xiaolin Wu's colour quantiser (Graphics Gems II, version 2, public domain), written anew ---- */
typedef struct { int lo[3], hi[3], vol; } box_t; typedef int cells_t[33][33][33]; static cells_t weight, moment[3]; static double square[33][33][33];	/* double: a float loses too much when millions of places are added */
#define SUM8( m, b )	( (m)[(b)->hi[0]][(b)->hi[1]][(b)->hi[2]] - (m)[(b)->hi[0]][(b)->hi[1]][(b)->lo[2]] - (m)[(b)->hi[0]][(b)->lo[1]][(b)->hi[2]] + (m)[(b)->hi[0]][(b)->lo[1]][(b)->lo[2]] \
	- (m)[(b)->lo[0]][(b)->hi[1]][(b)->hi[2]] + (m)[(b)->lo[0]][(b)->hi[1]][(b)->lo[2]] + (m)[(b)->lo[0]][(b)->lo[1]][(b)->hi[2]] - (m)[(b)->lo[0]][(b)->lo[1]][(b)->lo[2]] )
static int Vol( const box_t *b, cells_t m ) { return SUM8( m, b ); }
static float Var( const box_t *b ) { float r = Vol( b, moment[0] ), g = Vol( b, moment[1] ), l = Vol( b, moment[2] ); double x = SUM8( square, b ); return x - ( r*r + g*g + l*l ) / (float)Vol( b, weight ); }
static float Maximize( const box_t *b, int axis, int *cut, const int whole[3], int wholeWeight ) {
	int i, k, h[3], w; float best = 0, t; box_t q = *b; *cut = -1;
	for ( i = b->lo[axis] + 1 ; i < b->hi[axis] ; i++ ) { q.hi[axis] = i; for ( k = 0 ; k < 3 ; k++ ) h[k] = Vol( &q, moment[k] ); w = Vol( &q, weight ); if ( !w ) continue; t = ( (float)h[0]*h[0] + (float)h[1]*h[1] + (float)h[2]*h[2] ) / w; for ( k = 0 ; k < 3 ; k++ ) h[k] = whole[k] - h[k]; w = wholeWeight - w; if ( !w ) continue; t += ( (float)h[0]*h[0] + (float)h[1]*h[1] + (float)h[2]*h[2] ) / w; if ( t > best ) { best = t; *cut = i; } }
	return best;
}
static qboolean CutBox( box_t *a, box_t *b ) {
	int cut[3], whole[3], k, w, axis; float m[3]; for ( k = 0 ; k < 3 ; k++ ) whole[k] = Vol( a, moment[k] ); w = Vol( a, weight ); for ( k = 0 ; k < 3 ; k++ ) m[k] = Maximize( a, k, &cut[k], whole, w );
	if ( m[0] >= m[1] && m[0] >= m[2] ) { axis = 0; if ( cut[0] < 0 ) return qfalse; } else axis = m[1] >= m[0] && m[1] >= m[2] ? 1 : 2;
	*b = *a; b->lo[axis] = a->hi[axis] = cut[axis]; for ( k = 0 ; k < 2 ; k++ ) { box_t *q = k ? b : a; q->vol = ( q->hi[0] - q->lo[0] ) * ( q->hi[1] - q->lo[1] ) * ( q->hi[2] - q->lo[2] ); } return qtrue;
}
static int Quantise( int total, byte pal[256][3] ) {	/* number 0 stays free: nothing there */
	static box_t box[256]; float v[256], t; int i, k, n = 255, next = 0, r, g, b; memset( weight, 0, sizeof( weight ) ); memset( moment, 0, sizeof( moment ) ); memset( square, 0, sizeof( square ) );
	for ( i = 0 ; i < total ; i++ ) { const short *c = points[i]; if ( c[0] < 0 ) continue; r = ( c[0] >> 3 ) + 1; g = ( c[1] >> 3 ) + 1; b = ( c[2] >> 3 ) + 1; weight[r][g][b]++; for ( k = 0 ; k < 3 ; k++ ) moment[k][r][g][b] += c[k]; square[r][g][b] += ( c[0]*c[0] + c[1]*c[1] + c[2]*c[2] ); }
	for ( r = 1 ; r < 33 ; r++ ) { int area[4][33]; double area2[33]; memset( area, 0, sizeof( area ) ); memset( area2, 0, sizeof( area2 ) );
		for ( g = 1 ; g < 33 ; g++ ) { int line[4] = { 0, 0, 0, 0 }; double line2 = 0; for ( b = 1 ; b < 33 ; b++ ) { line[3] += weight[r][g][b]; for ( k = 0 ; k < 3 ; k++ ) line[k] += moment[k][r][g][b]; line2 += square[r][g][b]; for ( k = 0 ; k < 4 ; k++ ) area[k][b] += line[k]; area2[b] += line2;
				weight[r][g][b] = weight[r-1][g][b] + area[3][b]; for ( k = 0 ; k < 3 ; k++ ) moment[k][r][g][b] = moment[k][r-1][g][b] + area[k][b]; square[r][g][b] = square[r-1][g][b] + area2[b]; } } }
	for ( k = 0 ; k < 3 ; k++ ) { box[0].lo[k] = 0; box[0].hi[k] = 32; } v[0] = 0;
	for ( i = 1 ; i < n ; i++ ) { if ( CutBox( &box[next], &box[i] ) ) { v[next] = box[next].vol > 1 ? Var( &box[next] ) : 0; v[i] = box[i].vol > 1 ? Var( &box[i] ) : 0; } else { v[next] = 0; i--; }
		next = 0; t = v[0]; for ( k = 1 ; k <= i ; k++ ) if ( v[k] > t ) { t = v[k]; next = k; } if ( t <= 0 ) { n = i + 1; break; } }
	for ( i = 0 ; i < n ; i++ ) { int w = Vol( &box[i], weight ); for ( k = 0 ; k < 3 ; k++ ) pal[i + 1][k] = w ? Vol( &box[i], moment[k] ) / w : 0; } return n;
}

/* ---- packing ---- */
/* A column, upwards: runs as count - 2, value; single values behind minus their number. The rest are EA's slips: the last run
 * of a column is written as its count, a last single value always stands alone and an open group in front of it keeps the number
 * 0; a run ends at 129; after 128 single values one is lost. */
static int Pack( const byte *v, int n, byte *out ) {
	int i = 0, o = 0, group = -1, count = 0;	/* group: where the number of the open group stands */
	while ( i < n ) { int r = 1; while ( i + r < n && r < 129 && v[i + r] == v[i] ) r++;
		if ( r == 129 ) { if ( group >= 0 ) { out[group] = -count; group = -1; } out[o++] = 0x81; out[o++] = v[i]; i += r; continue; }
		if ( i + r == n ) { if ( r >= 2 ) { if ( group >= 0 ) out[group] = -count; out[o++] = r; } else { if ( group >= 0 ) out[group] = 0; out[o++] = (byte)-1; } out[o++] = v[i]; return o; }
		if ( r >= 2 ) { if ( group >= 0 ) { out[group] = -count; group = -1; } out[o++] = r - 2; out[o++] = v[i]; i += r; continue; }
		if ( group >= 0 && count == 128 ) { out[group] = -count; group = -1; i++; continue; }
		if ( group < 0 ) { group = o++; count = 0; } out[o++] = v[i++]; count++; }
	return o;
}
static int headAt[0x10000], tailAt[0x10000], *nextAt, maxNext, indexed;	/* the places in the data by their first two bytes, in rising order */
static void Index( void ) { for ( ; indexed + 1 < numGridData ; indexed++ ) { int h = gridData[indexed] | gridData[indexed + 1] << 8; if ( indexed >= maxNext ) { maxNext = maxNext ? maxNext * 2 : 0x40000; nextAt = realloc( nextAt, maxNext * sizeof( int ) ); } nextAt[indexed] = -1; if ( headAt[h] < 0 ) headAt[h] = indexed; else nextAt[tailAt[h]] = indexed; tailAt[h] = indexed; } }
static int AddColumn( const byte *c, int len, int base ) {	/* the first copy in the data, or what fits onto its end, or new */
	int h = c[0] | c[1] << 8, i; while ( headAt[h] >= 0 && headAt[h] < base ) headAt[h] = nextAt[headAt[h]];
	for ( i = headAt[h] ; i >= 0 && i + len <= numGridData ; i = nextAt[i] ) if ( !memcmp( gridData + i, c, len ) ) return i;
	i = numGridData - len + 1; if ( i < base ) i = base; for ( ; i < numGridData ; i++ ) if ( !memcmp( gridData + i, c, numGridData - i ) ) break;
	if ( i + len > MAX_MAP_LIGHTGRID ) Error( "MAX_MAP_LIGHTGRID" ); memcpy( gridData + i, c, len ); numGridData = i + len; Index(); return i;
}
static byte pal[256][3];
static void Match( int num ) {	/* the nearest colour; equal neighbours are common */
	int i, z, best = 0, last = -1; for ( z = 0 ; z < gridN[2] ; z++ ) { const short *c = points[num * gridN[2] + z]; int d, most = 1 << 30, key; if ( c[0] < 0 ) { values[num * gridN[2] + z] = 0; continue; } key = c[0] << 16 | c[1] << 8 | c[2];
		if ( key != last ) { last = key; for ( i = 1 ; i <= numGridPalette ; i++ ) { int r = c[0] - pal[i][0], g = c[1] - pal[i][1], b = c[2] - pal[i][2]; d = r*r + g*g + b*b; if ( d < most ) { most = d; best = i; } } } values[num * gridN[2] + z] = best; }
}
void LightGrid( void ) {
	int k, x, y, n, base = 0, total, num, d, told = 0; const dmodel_t *m = &dmodels[0]; byte *buf;
	step[0] = step[1] = extraGrid ? 1 : 4; step[2] = extraGrid ? 1 : 8; for ( k = 0 ; k < 3 ; k++ ) { gridLo[k] = ceil( m->mins[k] / GRID ); gridN[k] = floor( m->maxs[k] / GRID ) - gridLo[k] + 1; if ( gridN[k] < 1 ) gridN[k] = 1; nodeN[k] = ( gridN[k] - 1 ) / step[k] + 1; }
	n = nodeN[0] * nodeN[1] * nodeN[2]; nodes = malloc( n * sizeof( *nodes ) ); num = gridN[0] * gridN[1]; total = num * gridN[2]; points = malloc( total * sizeof( *points ) ); values = calloc( total, 1 );
	RunThreadsOnIndividual( n, qfalse, Node ); RunThreadsOnIndividual( num, qfalse, Column ); numGridPalette = Quantise( total, pal ); RunThreadsOnIndividual( num, qfalse, Match ); memcpy( gridPalette, pal, 768 ); numGridPalette = 768;
	buf = malloc( gridN[2] * 2 + 16 ); numGridData = 0; memset( headAt, -1, sizeof( headAt ) );
	for ( x = 0 ; x < gridN[0] ; x++ ) { gridOffsets[x] = base >> 8;
		for ( y = 0 ; y < gridN[1] ; y++ ) { int c = x * gridN[1] + y, at = AddColumn( buf, Pack( values + c * gridN[2], gridN[2], buf ), base ) - base; if ( at > 65535 && !told++ ) _printf( "WARNING: the map is too large for its light grid, some places will be wrong\n" ); gridOffsets[gridN[0] + c] = at; }
		for ( d = numGridData - base + 0x2000 ; d >= 0x10000 ; d -= 256 ) base += 256; }
	numGridOffsets = gridN[0] + num; free( nodes ); free( points ); free( values ); free( buf );
}
