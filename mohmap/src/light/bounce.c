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
/* bounce.c -- light that comes back from surfaces, with MOHlight's rules. The idea is that of id's
 * radiosity tools (qrad3 in the Quake 2 tools, GPL). Several of the rules are EA's mistakes:
 * some are only followed with --use-legacy-ea-logic, others always, because its maps have them. */
#include "light.h"

#define UNIT	16384		/* transfers are whole numbers, this many times too large */
#define MOST	0.4
typedef struct { winding_t *w; vec3_t p, n, mins, maxs, refl, light, total, got; float dist, area, sum; int leaf, surface, next; } patch_t;	/* n: of the surface */
typedef struct { int from; float amount; } link_t;
typedef struct { int b; float toB, toA, shareB, shareA; } pair_t;	/* what a patch exchanges with an earlier one */
static patch_t *patches; static int numPatches, maxPatches, *first; static link_t **links; static int *numLinks; static pair_t **pairs; static int *numPairs;
static int least; static float leastX; static int *byCluster, *clusterStart, numClusters;

static int NewPatch( int surface, int after ) {	/* after: the patch before it in the surface's list, or -1 */
	patch_t *p; if ( numPatches == maxPatches ) { maxPatches = maxPatches ? maxPatches * 2 : 4096; patches = realloc( patches, maxPatches * sizeof( *patches ) ); } p = &patches[numPatches]; memset( p, 0, sizeof( *p ) ); p->surface = surface;
	if ( after < 0 ) { p->next = -1; if ( first[surface] < 0 ) first[surface] = numPatches; else { p->next = first[surface]; first[surface] = numPatches; } } else { p->next = patches[after].next; patches[after].next = numPatches; } return numPatches++;
}

/* ---- cutting flat faces ---- */
static vec3_t faceMins, faceMaxs, faceNormal;
static void Centre( const winding_t *w, vec3_t out ) { WindingCenter( (winding_t *)w, out ); VectorAdd( out, faceNormal, out ); }
static float Size( const winding_t *w, vec3_t mins, vec3_t maxs, int *axis ) { int k; float most = -1; WindingBounds( (winding_t *)w, mins, maxs ); for ( k = 0 ; k < 3 ; k++ ) if ( maxs[k] - mins[k] > most ) { most = maxs[k] - mins[k]; *axis = k; } return most; }
static qboolean AtEdge( const vec3_t mins, const vec3_t maxs ) { int k; for ( k = 0 ; k < 3 ; k++ ) if ( ( mins[k] == faceMins[k] || maxs[k] == faceMaxs[k] ) && maxs[k] - mins[k] > minChop ) return qtrue; return qfalse; }
/* The middle of a piece is in solid: the part up to what separates a corner from the middle becomes a piece of its own. qfalse:
 * the piece is thrown away */
static void Unlink( int at ) { int *p = &first[patches[at].surface]; while ( *p != at ) p = &patches[*p].next; *p = patches[at].next; FreeWinding( patches[at].w ); patches[at].w = NULL; patches[at].surface = -1; }
static void Settle( int at ) {
	vec3_t mins, maxs, c, from, dir, best, bestDir; int axis, i, k, n; float far; winding_t *f, *b, *w;
	while ( 1 ) { w = patches[at].w; Centre( w, c ); if ( notrace || !PointInSolid( c ) ) break; if ( Size( w, mins, maxs, &axis ) <= 16 ) break;
		for ( far = 0, i = 0 ; i < w->numpoints ; i++ ) { float len, g; vec3_t cut, m; vec_t d; VectorAdd( w->p[i], faceNormal, from ); VectorSubtract( c, from, dir ); VectorNormalize( dir, dir ); VectorAdd( from, dir, from ); if ( PointInSolid( from ) ) continue;
			VectorSubtract( c, from, m ); len = VectorLength( m ); g = HitFraction( from, c ); if ( g <= far || g * len <= 1 || ( 1 - g ) * len <= 1 ) continue; for ( k = 0 ; k < 3 ; k++ ) cut[k] = from[k] + g * ( c[k] - from[k] ); d = DotProduct( cut, dir );
			ClipWindingEpsilon( w, dir, d, 0.1, &f, &b ); if ( f && b ) { Centre( b, m ); if ( !PointInSolid( m ) ) { far = g; VectorCopy( cut, best ); VectorCopy( dir, bestDir ); } } if ( f ) FreeWinding( f ); if ( b ) FreeWinding( b ); }
		if ( !far ) { Unlink( at ); return; }
		ClipWindingEpsilon( w, bestDir, DotProduct( best, bestDir ), 0.1, &f, &b ); FreeWinding( w ); n = NewPatch( patches[at].surface, at ); patches[n].w = b; patches[at].w = f; }
}
static void Cut( int surface, winding_t *w ) {
	int stack[4096], sp = 0, at; float *limit = malloc( sizeof( float ) ), now = chop; int maxLimit = 1, base = numPatches; at = NewPatch( surface, -1 ); patches[at].w = w; limit[0] = now;
	while ( 1 ) {
		while ( 1 ) { vec3_t mins, maxs, n = { 0, 0, 0 }; int axis, k, back; winding_t *f, *b; float size = Size( patches[at].w, mins, maxs, &axis ); now = limit[at - base]; if ( size <= now && !AtEdge( mins, maxs ) ) break; if ( sp == 4096 ) break;
			n[axis] = 1; ClipWindingEpsilon( patches[at].w, n, ( mins[axis] + maxs[axis] ) * 0.5, 0.1, &f, &b ); if ( !f || !b ) { if ( f ) FreeWinding( f ); if ( b ) FreeWinding( b ); break; }
			FreeWinding( patches[at].w ); patches[at].w = f; back = NewPatch( surface, at ); patches[back].w = b; if ( back - base >= maxLimit ) { maxLimit = ( back - base ) * 2 + 16; limit = realloc( limit, maxLimit * sizeof( float ) ); }
			for ( k = 0 ; k < 2 ; k++ ) { int q = k ? at : back; float s = Size( patches[q].w, mins, maxs, &axis ); limit[q - base] = now; if ( s < now && AtEdge( mins, maxs ) ) limit[q - base] = now / 2 > minChop ? now / 2 : minChop; }
			stack[sp++] = back; }
		Settle( at ); if ( !sp ) break; at = stack[--sp]; }
	free( limit );
}
/* the corners of a face with their normals: without the middle of a fan and double ones, but with those on a straight line */
static int Outline( int i, vec3_t *p, vec3_t *normals ) {
	const dsurface_t *s = &drawSurfaces[i]; int at, k, m = 0, n = s->numVerts; if ( n > 3 && s->numIndexes == 3 * n - 3 ) n--; if ( n > MAX_POINTS_ON_WINDING ) n = MAX_POINTS_ON_WINDING;
	for ( at = 0 ; at < n ; at++ ) { const drawVert_t *v = &drawVerts[s->firstVert + at], *q = &drawVerts[s->firstVert + ( at + 1 ) % n]; for ( k = 0 ; k < 3 && fabs( v->xyz[k] - q->xyz[k] ) <= 0.001 ; k++ ) ; if ( k == 3 ) continue; VectorAdd( v->xyz, surfaceOrigin[i], p[m] ); if ( normals ) VectorCopy( v->normal, normals[m] ); m++; }
	return m;
}
static void FacePatches( int i ) {
	winding_t *w = AllocWinding( MAX_POINTS_ON_WINDING ); vec3_t a, b, plane; int at; w->numpoints = Outline( i, w->p, NULL );
	/* EA's mistake: a face whose first three corners are in line takes no part. That is every other piece of a wall with windows. */
	if ( w->numpoints < 3 ) return; if ( legacy ) { VectorSubtract( w->p[2], w->p[0], a ); VectorSubtract( w->p[1], w->p[0], b ); CrossProduct( a, b, plane ); if ( !VectorNormalize( plane, plane ) ) return; }
	else { VectorCopy( drawSurfaces[i].lightmapVecs[2], plane ); if ( !VectorNormalize( plane, plane ) || WindingArea( w ) < 0.01 ) return; }
	VectorCopy( plane, faceNormal ); WindingBounds( w, faceMins, faceMaxs ); { float dist = DotProduct( w->p[0], plane ); Cut( i, w );
	for ( at = first[i] ; at >= 0 ; at = patches[at].next ) { patch_t *p = &patches[at]; VectorCopy( plane, p->n ); p->dist = dist; Centre( p->w, p->p ); p->area = WindingArea( p->w ); WindingBounds( p->w, p->mins, p->maxs ); } }
}
/* EA forgets the place of a brush entity here: the patches of its curves are where they would be without it */
static void CurvePatches( int i ) {
	const sheet_t *h = &sheets[i]; int x, y, k, w = h->width;
	for ( y = 0 ; y < h->height ; y += 2 ) for ( x = 0 ; x < w ; x += 2 ) { const float *c = h->mesh[y * w + x]; float across = 0, down = 0; vec3_t d, mins, maxs, at; int side; patch_t *p; VectorSubtract( c, surfaceOrigin[i], at ); VectorCopy( at, mins ); VectorCopy( at, maxs );
		for ( side = 0 ; side < 4 ; side++ ) { const float *q; int a = x + ( side == 0 ? -1 : side == 1 ), b = y + ( side == 2 ? -1 : side == 3 ); if ( a < 0 || b < 0 || a >= w || b >= h->height ) continue; q = h->mesh[b * w + a]; VectorSubtract( q, c, d ); if ( side < 2 ) across += VectorLength( d ); else down += VectorLength( d ); for ( k = 0 ; k < 3 ; k++ ) { float m = ( q[k] + c[k] ) * 0.5 - surfaceOrigin[i][k]; if ( m < mins[k] ) mins[k] = m; if ( m > maxs[k] ) maxs[k] = m; } }
		if ( across == 0 || down == 0 || ( !notrace && PointInSolid( at ) ) ) continue; k = NewPatch( i, -1 ); p = &patches[k]; VectorCopy( at, p->p ); VectorCopy( h->meshNormal[y * w + x], p->n ); p->dist = DotProduct( p->p, p->n ); p->area = across * down; VectorCopy( mins, p->mins ); VectorCopy( maxs, p->maxs ); }
}
static void TerrainPatches( int num ) {
	const dterraPatch_t *t = &dterrain[num]; int k = extra ? 1 : fast ? 4 : 2, x, y, a, b, i = numDrawSurfaces + num;
	for ( y = 0 ; y < 8 ; y += k ) for ( x = 0 ; x < 8 ; x += k ) { patch_t *p; vec3_t c, n = { 0, 0, 0 }; float sum = 0, lo = 1e30, hi = -1e30;
		for ( b = 0 ; b < 2 ; b++ ) for ( a = 0 ; a < 2 ; a++ ) { VectorAdd( n, terrainNormal[num][y + b * k][x + a * k], n ); sum += 2 * t->iBaseHeight + 2 * t->heightmap[( y + b * k ) * 9 + x + a * k]; }
		for ( b = 0 ; b <= k ; b++ ) for ( a = 0 ; a <= k ; a++ ) { float z = 2 * t->iBaseHeight + 2 * t->heightmap[( y + b ) * 9 + x + a]; if ( z < lo ) lo = z; if ( z > hi ) hi = z; }
		if ( !legacy ) {	/* on the ground in the middle, the box around the real heights */
			float base = t->iBaseHeight; const byte *q = &t->heightmap[y * 9 + x]; VectorNormalize( n, n ); lo -= base; hi -= base;
			c[0] = ( t->x + x + k * 0.5 ) * 64; c[1] = ( t->y + y + k * 0.5 ) * 64; c[2] = base + ( k > 1 ? 2.0 * q[k / 2 * 10] : ( q[0] + q[1] + q[9] + q[10] ) * 0.5 ); { float dist = DotProduct( c, n ); vec3_t up; int at;
			VectorAdd( c, n, up ); if ( !notrace && PointInSolid( up ) ) continue; at = NewPatch( i, -1 ); p = &patches[at]; VectorCopy( up, p->p ); VectorCopy( n, p->n ); p->dist = dist; }
			p->area = k * k * 4096; VectorSet( p->mins, ( t->x + x ) * 64, ( t->y + y ) * 64, lo ); VectorSet( p->maxs, p->mins[0] + k * 64, p->mins[1] + k * 64, hi ); continue; }
		/* two mistakes of EA's: the base height counts twice, and four corners are divided by the number of all points */
		VectorSet( c, ( t->x + x + k * 0.5 ) * 64, ( t->y + y + k * 0.5 ) * 64, sum / ( ( k + 1 ) * ( k + 1 ) ) ); if ( !notrace && PointInSolid( c ) ) continue;
		{ int at = NewPatch( i, -1 ); p = &patches[at]; } VectorCopy( c, p->p ); VectorNormalize( n, p->n ); p->dist = DotProduct( p->p, p->n ); p->area = k * k * 4096; VectorSet( p->mins, ( t->x + x ) * 64, ( t->y + y ) * 64, lo ); VectorSet( p->maxs, p->mins[0] + k * 64, p->mins[1] + k * 64, hi ); }
}

/* ---- light of the patches ---- */
static void Soften( const vec3_t in, vec3_t out ) { float m = in[0]; int k; if ( in[1] > m ) m = in[1]; if ( in[2] > m ) m = in[2]; VectorCopy( in, out ); if ( m > 255 ) { float s = ( ( m - 255 ) * 0.005 + 255 ) / m; for ( k = 0 ; k < 3 ; k++ ) { out[k] *= s; if ( out[k] > 255 ) out[k] = 255; } } }
static float SumPoints( const patch_t *p, vec3_t sum ) {	/* half of the light of the surface's points in the box; their number */
	const sheet_t *h = &sheets[p->surface]; int i, k, n = h->width * h->height, count = 0; vec3_t c; for ( i = 0 ; i < n ; i++ ) { const sample_t *o = &h->s[i]; float f = 0.5; if ( !o->state ) continue; for ( k = 0 ; k < 3 && o->p[k] > p->mins[k] - 8 && o->p[k] < p->maxs[k] + 8 ; k++ ) ; if ( k < 3 ) continue;
		if ( h->mesh ) { float d = DotProduct( p->n, o->n ); count++; if ( d <= 0.01 ) continue; f *= d; } else count++; Soften( h->color[i], c ); VectorMA( sum, f, c, sum ); } return count;
}
static void FirstLight( int i ) {
	patch_t *p = &patches[i]; vec3_t c = { 0, 0, 0 }; float n; int k; if ( p->surface < 0 ) return; n = SumPoints( p, c ); for ( k = 0 ; k < 3 ; k++ ) p->light[k] = n ? c[k] / n * p->refl[k] : 0; p->leaf = LeafAt( p->p );
}

/* ---- who gives to whom ---- */
static void Pairs( int num ) {
	patch_t *a = &patches[num], *b; int i, c, ca, n = 0, max = 0, faceSurface = -1; qboolean faceOk = qfalse; pair_t *l = NULL; if ( a->surface < 0 || ( ca = dleafs[a->leaf].cluster ) < 0 ) return;
	for ( c = 0 ; c < numClusters ; c++ ) { if ( clusterStart[c] == clusterStart[c + 1] || !ClusterSees( ca, c ) ) continue;
		for ( i = clusterStart[c] ; i < clusterStart[c + 1] ; i++ ) { int nb = byCluster[i]; vec3_t d; float cosA, cosB, x, toB, toA, most; double len, loss; if ( nb >= num ) break; b = &patches[nb];
			if ( b->surface < numDrawSurfaces && !sheets[b->surface].mesh && b->surface == faceSurface ) { if ( !faceOk ) continue; } else { faceSurface = b->surface; faceOk = DotProduct( a->n, b->n ) <= 0.999; if ( !faceOk ) continue; }
			if ( DotProduct( a->n, b->p ) < a->dist + 1.01 ) continue;
			VectorSubtract( b->p, a->p, d ); len = DotProduct( d, d ); cosA = DotProduct( d, a->n ); cosB = -DotProduct( d, b->n ); if ( cosB <= 0 || cosA <= 0 ) continue; x = cosA * cosB / ( len * len ); if ( x <= leastX ) continue;
			most = MOST / b->area; toB = ( x < most ? x : most ) * a->area * UNIT; most = MOST / a->area; toA = ( x < most ? x : most ) * b->area * UNIT; if ( toB < least && toA < least ) continue; if ( legacy ) { if ( toB > 65535 ) toB = 65535; if ( toA > 65535 ) toA = 65535; }
			loss = pow( 1.0 - attenuation, sqrt( len ) / 16 ); toB *= loss; toA *= loss; if ( toB < least && toA < least ) continue; if ( !Clear( a->p, b->p, b->leaf, b->leaf, NULL ) ) continue;
			if ( n == max ) { max = max ? max * 2 : 64; l = realloc( l, max * sizeof( *l ) ); } l[n].b = nb; l[n].toB = l[n].toA = 0; if ( toB >= least ) { l[n].toB = legacy ? (int)toB : toB; l[n].shareB = x * b->area < MOST ? x * b->area : MOST; } if ( toA >= least ) { l[n].toA = legacy ? (int)toA : toA; l[n].shareA = x * a->area < MOST ? x * a->area : MOST; } n++; } }
	pairs[num] = l; numPairs[num] = n;
}
/* EA's mistake: what a patch has to give is shared by the sum of what it *gets* links for. So a patch without such links gives
 * nothing, and one with few of them gives far too much, until it does not fit into 16 bits any more. */
/* As it was meant: what a patch has to give is shared by the sum of what it gives, so no more light leaves it than it has. */
static void FairLinks( void ) {
	int i, k, *fill = calloc( numPatches + 1, sizeof( int ) );
	for ( i = 0 ; i < numPatches ; i++ ) for ( k = 0 ; k < numPairs[i] ; k++ ) { const pair_t *l = &pairs[i][k]; if ( l->toB ) { numLinks[l->b]++; patches[i].sum += l->shareB; } if ( l->toA ) { numLinks[i]++; patches[l->b].sum += l->shareA; } }
	for ( i = 0 ; i < numPatches ; i++ ) links[i] = malloc( ( numLinks[i] + 1 ) * sizeof( link_t ) );
	for ( i = 0 ; i < numPatches ; i++ ) { for ( k = 0 ; k < numPairs[i] ; k++ ) { const pair_t *l = &pairs[i][k]; link_t *q;
			if ( l->toB ) { q = &links[l->b][fill[l->b]++]; q->from = i; q->amount = l->toB / patches[i].sum; }
			if ( l->toA ) { q = &links[i][fill[i]++]; q->from = l->b; q->amount = l->toA / patches[l->b].sum; } } free( pairs[i] ); }
	/* nothing gets more than if all it sees were as bright as what gives to it */
	for ( i = 0 ; i < numPatches ; i++ ) { double all = 0; for ( k = 0 ; k < numLinks[i] ; k++ ) all += links[i][k].amount; if ( all > UNIT ) for ( k = 0 ; k < numLinks[i] ; k++ ) links[i][k].amount *= UNIT / all; }
	free( fill );
}
static void MakeLinks( void ) {
	int i, k, *fill = calloc( numPatches + 1, sizeof( int ) );
	for ( i = 0 ; i < numPatches ; i++ ) for ( k = 0 ; k < numPairs[i] ; k++ ) { const pair_t *l = &pairs[i][k]; if ( l->toB ) { numLinks[l->b]++; patches[l->b].sum += l->shareB; } if ( l->toA ) { numLinks[i]++; patches[i].sum += l->shareA; } }
	for ( i = 0 ; i < numPatches ; i++ ) links[i] = malloc( ( numLinks[i] + 1 ) * sizeof( link_t ) );
	for ( i = 0 ; i < numPatches ; i++ ) { for ( k = 0 ; k < numPairs[i] ; k++ ) { const pair_t *l = &pairs[i][k]; link_t *q;
			if ( l->toB ) { float f = patches[i].sum > 0 ? 1.0 / patches[i].sum : 0; q = &links[l->b][fill[l->b]++]; q->from = i; q->amount = (unsigned short)(long long)( l->toB * f ); }
			if ( l->toA ) { float f = patches[l->b].sum > 0 ? 1.0 / patches[l->b].sum : 0; q = &links[i][fill[i]++]; q->from = l->b; q->amount = (unsigned short)(long long)( l->toA * f ); } } free( pairs[i] ); }
	free( fill );
}
static void Collect( int i ) { patch_t *p = &patches[i]; int k; VectorClear( p->got ); for ( k = 0 ; k < numLinks[i] ; k++ ) { const link_t *l = &links[i][k]; const float *c = patches[l->from].light; float t = l->amount; VectorMA( p->got, t, c, p->got ); } }

/* ---- surfaces that touch ---- */
typedef struct { vec3_t a, b, na, nb; int faces[2], next; } edge_t; static edge_t *edges; static int numEdges, maxEdges, edgeHash[4096]; static int **sides, *numSides;	/* of a surface, + 1, negative: the other way round */
static qboolean Same( const vec3_t a, const vec3_t b ) { return fabs( a[0] - b[0] ) < 0.001 && fabs( a[1] - b[1] ) < 0.001 && fabs( a[2] - b[2] ) < 0.001; }
static void AddEdge( int surface, const vec3_t a, const vec3_t b, const vec3_t na, const vec3_t nb ) {
	int k, i, h = 0, found = 0; edge_t *e; for ( k = 0 ; k < 3 ; k++ ) h = h * 31 + (int)floor( a[k] + b[k] + 0.40625 ); h &= 4095;
	for ( i = edgeHash[h] ; i >= 0 ; i = edges[i].next ) { e = &edges[i]; if ( Same( e->a, a ) && Same( e->b, b ) && DotProduct( e->na, na ) >= 0.99 && DotProduct( e->nb, nb ) >= 0.99 ) { found = i + 1; break; } if ( Same( e->a, b ) && Same( e->b, a ) && DotProduct( e->na, nb ) >= 0.99 && DotProduct( e->nb, na ) >= 0.99 ) { found = -i - 1; break; } }
	if ( found ) edges[abs( found ) - 1].faces[1] = surface;
	else { if ( numEdges == maxEdges ) { maxEdges = maxEdges ? maxEdges * 2 : 4096; edges = realloc( edges, maxEdges * sizeof( *edges ) ); } e = &edges[numEdges++]; VectorCopy( a, e->a ); VectorCopy( b, e->b ); VectorCopy( na, e->na ); VectorCopy( nb, e->nb ); e->faces[0] = surface; e->faces[1] = -1; e->next = edgeHash[h]; edgeHash[h] = numEdges - 1; found = numEdges; }
	sides[surface] = realloc( sides[surface], ( numSides[surface] + 1 ) * sizeof( int ) ); sides[surface][numSides[surface]++] = found;
}
static void SurfaceEdges( int i ) {
	const dsurface_t *s = &drawSurfaces[i]; const drawVert_t *v = drawVerts + s->firstVert; vec3_t a, b; int k, side, n;
	if ( !sheets[i].mesh ) { vec3_t c[MAX_POINTS_ON_WINDING], cn[MAX_POINTS_ON_WINDING]; n = Outline( i, c, cn ); for ( k = 0 ; k < n ; k++ ) AddEdge( i, c[k], c[( k + 1 ) % n], cn[k], cn[( k + 1 ) % n] ); return; }
	for ( side = 0 ; side < 4 ; side++ ) { int len = side < 2 ? s->patchWidth : s->patchHeight, step = side < 2 ? 1 : s->patchWidth, at = side == 1 ? ( s->patchHeight - 1 ) * s->patchWidth : side == 3 ? s->patchWidth - 1 : 0;
		for ( k = 0 ; k + 2 < len ; k += 2 ) { const drawVert_t *p = v + at + k * step, *m = p + step, *q = m + step; vec3_t d, e; float t; VectorSubtract( q->xyz, p->xyz, d ); if ( !VectorNormalize( d, d ) ) continue; VectorSubtract( m->xyz, p->xyz, e ); t = DotProduct( e, d ); VectorMA( e, -t, d, e ); if ( VectorLength( e ) >= 0.1 ) continue; VectorAdd( p->xyz, surfaceOrigin[i], a ); VectorAdd( q->xyz, surfaceOrigin[i], b ); AddEdge( i, a, b, p->normal, q->normal ); } }
}
/* ---- back to the light points ---- */
#define FAR_AWAY 1000
static int Neighbours( int i, int *out ) {
	int n = 0, k, j; out[n++] = i;
	if ( i >= numDrawSurfaces ) { const dterraPatch_t *p = &dterrain[i - numDrawSurfaces]; const int l[4] = { p->iNorth, p->iEast, p->iSouth, p->iWest }; for ( k = 0 ; k < 4 ; k++ ) { if ( l[k] < 0 || l[k] >= numTerraPatches ) continue; if ( l[k] < i - numDrawSurfaces ) break; out[n++] = numDrawSurfaces + l[k]; } return n; }
	for ( k = 0 ; k < numSides[i] ; k++ ) { int e = sides[i][k], o = e > 0 ? edges[e - 1].faces[1] : edges[-e - 1].faces[0]; if ( o < 0 ) continue; for ( j = 0 ; j < n && out[j] != o ; j++ ) ; if ( j < n ) break; out[n++] = o; } return n;
}
static qboolean InTriangle( const patch_t *a, const patch_t *b, const patch_t *c, const vec3_t p, double w[3] ) {
	vec3_t e, f, g, n, x; double area; float d; VectorSubtract( b->p, a->p, e ); VectorSubtract( c->p, a->p, f ); CrossProduct( e, f, n ); area = VectorLength( n ); if ( area < 0.1 ) return qfalse; VectorScale( n, 1.0 / area, n );
	VectorSubtract( p, a->p, g ); d = DotProduct( g, n ); VectorMA( g, -d, n, g ); CrossProduct( g, f, x ); w[1] = DotProduct( x, n ) / area; CrossProduct( e, g, x ); w[2] = DotProduct( x, n ) / area; w[0] = 1 - w[1] - w[2]; return w[0] >= 0 && w[1] >= 0 && w[2] >= 0;
}
static void Blend( const int *list, int n, const vec3_t p, vec3_t out ) {
	int i, k, at[3] = { -1, -1, -1 }; float d[3] = { FAR_AWAY, FAR_AWAY, FAR_AWAY }; const patch_t *a, *b, *c; double w[3]; VectorClear( out ); if ( !n ) return; if ( n == 1 ) { VectorCopy( patches[list[0]].total, out ); return; }
	for ( i = 0 ; i < n ; i++ ) { const float *q = patches[list[i]].p; double x = (double)q[0] - p[0], y = (double)q[1] - p[1], z = (double)q[2] - p[2], l = sqrt( x*x + y*y + z*z );
		if ( l < d[0] ) { d[2] = d[1]; at[2] = at[1]; d[1] = d[0]; at[1] = at[0]; d[0] = l; at[0] = list[i]; } else if ( l < d[1] ) { d[2] = d[1]; at[2] = at[1]; d[1] = l; at[1] = list[i]; } else if ( l < d[2] ) { d[2] = l; at[2] = list[i]; }
		if ( l < 0.001 ) { d[1] = FAR_AWAY; break; } }
	if ( at[0] < 0 ) return; a = &patches[at[0]]; if ( d[0] <= 0.001 * d[1] || at[1] < 0 ) { VectorCopy( a->total, out ); return; } b = &patches[at[1]];
	if ( at[2] >= 0 && d[2] <= 1.01 * d[0] ) { float m = 0; for ( i = 0 ; i < n ; i++ ) { const patch_t *q = &patches[list[i]]; if ( list[i] != at[0] && list[i] != at[1] && list[i] != at[2] ) { vec3_t e; VectorSubtract( q->p, p, e ); if ( VectorLength( e ) > 1.01 * d[0] ) continue; } VectorAdd( out, q->total, out ); m++; } VectorScale( out, 1.0 / m, out ); return; }
	if ( at[2] >= 0 ) { qboolean in = InTriangle( a, b, c = &patches[at[2]], p, w );
		if ( !in && n > 3 ) { float most = 5 * ( d[0] + d[1] ); for ( i = 0 ; i < n ; i++ ) { const patch_t *q = &patches[list[i]]; vec3_t e; float l; double u[3]; if ( list[i] == at[0] || list[i] == at[1] || list[i] == at[2] ) continue; VectorSubtract( q->p, p, e ); l = VectorLength( e ); if ( l >= most || !InTriangle( a, b, q, p, u ) ) continue; most = l; in = qtrue; c = q; memcpy( w, u, sizeof( w ) ); } }
		if ( in ) { for ( k = 0 ; k < 3 ; k++ ) out[k] = w[0] * a->total[k] + w[1] * b->total[k] + w[2] * c->total[k]; return; } }
	{ vec3_t e, f; double t; VectorSubtract( b->p, a->p, e ); VectorSubtract( p, a->p, f ); t = DotProduct( e, e ); t = t > 0 ? DotProduct( e, f ) / t : 0; if ( t < 0 ) t = 0; for ( k = 0 ; k < 3 ; k++ ) out[k] = a->total[k] + t * ( b->total[k] - a->total[k] ); }
}
/* The wall a face is a piece of: all flat faces in one plane. EA only looks at the pieces that share a whole edge, and takes the three
 * nearest patches. So a wall of many pieces got a stripe for each. Here all pieces blend the same patches, each by its size. */
#define NEAR 96
#define CELL 256.0
static int *cellNext, cellHash[16384];
static int HashOf( int x, int y, int z ) { return ( x * 73 + y * 1021 + z * 8191 ) & 16383; }
static void CellOf( const vec3_t p, int c[3] ) { int k; for ( k = 0 ; k < 3 ; k++ ) c[k] = (int)floor( p[k] / CELL ); }
static void HashPatches( void ) {
	int i, c[3]; memset( cellHash, -1, sizeof( cellHash ) ); cellNext = malloc( ( numPatches + 1 ) * sizeof( int ) );
	for ( i = numPatches - 1 ; i >= 0 ; i-- ) { const patch_t *p = &patches[i]; int h; if ( p->surface < 0 || p->surface >= numDrawSurfaces || sheets[p->surface].mesh ) continue; CellOf( p->p, c ); h = HashOf( c[0], c[1], c[2] ); cellNext[i] = cellHash[h]; cellHash[h] = i; }
}
/* the patches of the wall around a face, after its own */
static int WallPatches( int i, int **list, int m, int *max ) {
	const patch_t *o = &patches[first[i]]; const sheet_t *h = &sheets[i]; vec3_t mins, maxs; int k, j, x, y, z, a[3], b[3], c[3], had = m; ClearBounds( mins, maxs ); for ( k = 0 ; k < h->width * h->height ; k++ ) if ( h->s[k].state ) AddPointToBounds( h->s[k].p, mins, maxs );
	for ( k = 0 ; k < 3 ; k++ ) { mins[k] -= 2 * NEAR; maxs[k] += 2 * NEAR; } CellOf( mins, a ); CellOf( maxs, b );
	for ( z = a[2] ; z <= b[2] ; z++ ) for ( y = a[1] ; y <= b[1] ; y++ ) for ( x = a[0] ; x <= b[0] ; x++ ) for ( j = cellHash[HashOf( x, y, z )] ; j >= 0 ; j = cellNext[j] ) {
		const patch_t *q = &patches[j]; if ( q->surface == i || q->surface < 0 || DotProduct( q->n, o->n ) < 0.9995 || fabs( DotProduct( q->p, o->n ) - o->dist - 1 ) > 1.5 ) continue; CellOf( q->p, c ); if ( c[0] != x || c[1] != y || c[2] != z ) continue;
		for ( k = 0 ; k < 3 && q->p[k] > mins[k] && q->p[k] < maxs[k] ; k++ ) ; if ( k < 3 ) continue; for ( k = 0 ; k < had && (*list)[k] != j ; k++ ) ; if ( k < had ) continue; if ( m == *max ) *list = realloc( *list, ( *max *= 2 ) * sizeof( int ) ); (*list)[m++] = j; }
	return m;
}
/* qfalse: none can be seen from the point */
static qboolean BlendWall( const int *list, int n, const vec3_t p, const vec3_t normal, vec3_t out ) {
	int i, k; float r = NEAR, near[3] = { 1e9, 1e9, 1e9 }; double all = 0; vec3_t from, to, d; double sum[3] = { 0, 0, 0 };
	for ( i = 0 ; i < n ; i++ ) { float l; VectorSubtract( patches[list[i]].p, p, d ); l = VectorLength( d ); for ( k = 0 ; k < 3 ; k++ ) if ( l < near[k] ) { float t = near[k]; near[k] = l; l = t; } }
	if ( near[2] < 1e8 && near[2] * 1.25 > r ) r = near[2] * 1.25; else if ( near[2] > 1e8 ) r = 1e8;
	VectorMA( p, 7, normal, from );	/* over sills and frames */ if ( !notrace && !Clear( p, from, 0, -1, NULL ) ) VectorCopy( p, from );
	for ( i = 0 ; i < n ; i++ ) { const patch_t *q = &patches[list[i]]; double w; float l; VectorSubtract( q->p, p, d ); l = VectorLength( d ); if ( l >= r ) continue; w = 1 - (double)l * l / ( (double)r * r ); w *= w * q->area;
		VectorMA( q->p, 7, normal, to ); if ( !notrace && !Clear( from, to, 0, -1, NULL ) ) continue; for ( k = 0 ; k < 3 ; k++ ) sum[k] += w * q->total[k]; all += w; }
	if ( all <= 0 ) return qfalse; for ( k = 0 ; k < 3 ; k++ ) out[k] = sum[k] / all; return qtrue;
}
static vec3_t **bounced;
static void Back( int i ) {
	sheet_t *h = &sheets[i]; int *near = malloc( ( numSides && i < numDrawSurfaces ? numSides[i] + 2 : 6 ) * sizeof( int ) ), n, k, j, m = 0, max = 64, *list; if ( !h->s ) { free( near ); return; } n = Neighbours( i, near ); list = malloc( max * sizeof( int ) );
	for ( k = 0 ; k < n ; k++ ) for ( j = first[near[k]] ; j >= 0 ; j = patches[j].next ) { if ( m == max ) list = realloc( list, ( max *= 2 ) * sizeof( int ) ); list[m++] = j; }
	if ( first[i] < 0 ) m = 0;	/* no patch of its own: it stays dark */
	bounced[i] = calloc( h->width * h->height, sizeof( vec3_t ) );
	if ( m && !legacy && i < numDrawSurfaces && !h->mesh ) { int own = m; m = WallPatches( i, &list, m, &max ); for ( k = 0 ; k < h->width * h->height ; k++ ) if ( h->s[k].state && !BlendWall( list, m, h->s[k].p, drawSurfaces[i].lightmapVecs[2], bounced[i][k] ) ) Blend( list, own, h->s[k].p, bounced[i][k] ); }
	else if ( m ) for ( k = 0 ; k < h->width * h->height ; k++ ) if ( h->s[k].state ) Blend( list, m, h->s[k].p, bounced[i][k] ); free( near ); free( list );
}
void Radiosity( void ) {
	int i, k, pass, n = numSheets; first = malloc( ( n + 1 ) * sizeof( int ) ); for ( i = 0 ; i < n ; i++ ) first[i] = -1; least = extra ? 50 : fast ? 100 : 65; leastX = extra ? 7.5e-8 : fast ? 2.5e-7 : 1e-7;
	for ( i = 0 ; i < n ; i++ ) { vec3_t mean; float f; const shaderInfo_t *si; int from = numPatches, sh; if ( !sheets[i].s ) continue; sh = i < numDrawSurfaces ? drawSurfaces[i].shaderNum : dterrain[i - numDrawSurfaces].iShader; if ( i < numDrawSurfaces && dshaders[sh].surfaceFlags & ( SURF_NODRAW | SURF_SKY ) ) continue;
		if ( i >= numDrawSurfaces ) TerrainPatches( i - numDrawSurfaces ); else if ( sheets[i].mesh ) CurvePatches( i ); else FacePatches( i );
		si = ShaderInfoForShader( dshaders[sh].shader ); MeanColor( si, mean ); f = radScale * ReflectOf( si ); for ( ; from < numPatches ; from++ ) for ( k = 0 ; k < 3 ; k++ ) patches[from].refl[k] = f * ( 1 - 0.3 * ( 1 - mean[k] ) ) / UNIT; }
	RunThreadsOnIndividual( numPatches, qfalse, FirstLight );
	/* the patches of faces and curves, by cluster */
	for ( i = 0 ; i < numleafs ; i++ ) if ( dleafs[i].cluster >= numClusters ) numClusters = dleafs[i].cluster + 1; clusterStart = calloc( numClusters + 2, sizeof( int ) ); byCluster = malloc( ( numPatches + 1 ) * sizeof( int ) );
#define TAKES_PART( p ) ( (p)->surface >= 0 && (p)->surface < numDrawSurfaces && dleafs[(p)->leaf].cluster >= 0 )
	for ( i = 0 ; i < numPatches ; i++ ) if ( TAKES_PART( &patches[i] ) ) clusterStart[dleafs[patches[i].leaf].cluster + 1]++; for ( i = 0 ; i < numClusters ; i++ ) clusterStart[i + 1] += clusterStart[i];
	{ int *fill = malloc( ( numClusters + 1 ) * sizeof( int ) ); memcpy( fill, clusterStart, ( numClusters + 1 ) * sizeof( int ) ); for ( i = 0 ; i < numPatches ; i++ ) if ( TAKES_PART( &patches[i] ) ) byCluster[fill[dleafs[patches[i].leaf].cluster]++] = i; free( fill ); }
	pairs = calloc( numPatches + 1, sizeof( *pairs ) ); numPairs = calloc( numPatches + 1, sizeof( int ) ); links = calloc( numPatches + 1, sizeof( *links ) ); numLinks = calloc( numPatches + 1, sizeof( int ) );
	RunThreadsOnIndividual( numPatches, qfalse, Pairs ); if ( legacy ) MakeLinks(); else FairLinks();
	for ( pass = 0 ; pass < bounces ; pass++ ) { RunThreadsOnIndividual( numPatches, qfalse, Collect ); for ( i = 0 ; i < numPatches ; i++ ) { patch_t *p = &patches[i]; for ( k = 0 ; k < 3 ; k++ ) { p->total[k] += p->got[k]; p->light[k] = p->got[k] * p->refl[k]; } } }
	memset( edgeHash, -1, sizeof( edgeHash ) ); sides = calloc( numDrawSurfaces + 1, sizeof( *sides ) ); numSides = calloc( numDrawSurfaces + 1, sizeof( int ) ); for ( i = 0 ; i < numDrawSurfaces ; i++ ) if ( sheets[i].s ) SurfaceEdges( i );
	if ( !legacy ) HashPatches(); bounced = calloc( n + 1, sizeof( *bounced ) ); RunThreadsOnIndividual( n, qfalse, Back ); for ( i = 0 ; i < n ; i++ ) if ( bounced[i] ) { sheet_t *h = &sheets[i]; for ( k = 0 ; k < h->width * h->height ; k++ ) VectorAdd( h->color[k], bounced[i][k], h->color[k] ); free( bounced[i] ); }
	_printf( "%5i radiosity patches\n", numPatches );
}

/* ---- for static models ---- */
/* The light is taken anew from the light points, now with the bounced light in them. EA does not clear the counter: it still
 * holds a third of the last red light that came in. */
static void LastLight( int i ) { patch_t *p = &patches[i]; vec3_t c = { 0, 0, 0 }; float n; int k; if ( p->surface < 0 ) return; n = SumPoints( p, c ); if ( legacy ) n += p->got[0] / 3; for ( k = 0 ; k < 3 ; k++ ) p->light[k] = p->refl[k] * p->total[k] / UNIT + ( n > 0 ? c[k] / n * p->refl[k] : 0 ); }
void BouncedForModels( void ) { RunThreadsOnIndividual( numPatches, qfalse, LastLight ); }
void BouncedVertex( const vec3_t p, const vec3_t n, int leaf, vec3_t out ) {
	int i, c, cl = dleafs[leaf].cluster; VectorClear( out );
	for ( c = 0 ; c < numClusters ; c++ ) { if ( clusterStart[c] == clusterStart[c + 1] || !ClusterSees( cl, c ) ) continue;
		for ( i = clusterStart[c] ; i < clusterStart[c + 1] ; i++ ) { const patch_t *q = &patches[byCluster[i]]; vec3_t d; double len; float x, w; if ( q->sum <= 0 && ( legacy || q->surface < 0 ) ) continue; if ( DotProduct( q->n, p ) < q->dist ) continue; VectorSubtract( q->p, p, d ); len = DotProduct( d, d ); if ( len < 1 ) continue;
			x = fabs( DotProduct( d, n ) * DotProduct( d, q->n ) ) / ( len * len ); if ( x <= leastX ) continue; if ( x * 4096 > MOST ) x = MOST / 4096; w = x * q->area * UNIT; if ( w > 65535 ) w = 65535; if ( w < least ) continue; w *= pow( 1.0 - attenuation, sqrt( len ) / 16 ); if ( w < least ) continue;
			if ( !Clear( p, q->p, leaf, q->leaf, NULL ) ) continue; VectorMA( out, w, q->light, out ); } }
}
