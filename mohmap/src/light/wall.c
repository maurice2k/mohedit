/*
This file is part of mohmap. It is free software; you can redistribute it and/or modify it under the terms of the GNU General Public
License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later version. It comes
without any warranty; see COPYING.txt.
*/
/* wall.c -- one light for all pieces of a wall. Every piece has light points of its own, at other places and in other steps than its
 * neighbour. So the same shadow looked different on both sides of a seam, and blotchy. Here each light point takes the light of all
 * points around it on the wall, whichever piece they belong to: a slope is fitted through them, the nearer the more they count.
 * Not with the legacy rules. */
#include "light.h"

#define REACH 30.0			/* units; light points are mostly 16 apart, and up to 23 on slanted walls */
#define CELL 32.0
#define HASH 1048576
typedef struct { vec3_t p, n, color; float area; int surface, next; } point_t;
static point_t *points; static int numPoints, *hash; static vec3_t **even;

static int HashOf( int x, int y, int z ) { return ( (unsigned)x * 73856093u ^ (unsigned)y * 19349663u ^ (unsigned)z * 83492791u ) & ( HASH - 1 ); }
static int Cell( float v ) { return (int)floor( v / CELL ); }
static qboolean Flat( int i ) { return i < numDrawSurfaces && sheets[i].s && !sheets[i].mesh && drawSurfaces[i].surfaceType == MST_PLANAR; }
/* faces that are to look round have a light of their own at each point */
static qboolean Round( int i ) { const dsurface_t *s = &drawSurfaces[i]; int k; for ( k = 0 ; k < s->numVerts ; k++ ) if ( DotProduct( drawVerts[s->firstVert + k].normal, s->lightmapVecs[2] ) < 0.999 ) return qtrue; return qfalse; }
static qboolean Inside( const vec3_t *c, int n, const vec3_t normal, const vec3_t p ) {
	int i; qboolean left = qfalse, right = qfalse;
	for ( i = 0 ; i < n ; i++ ) { vec3_t e, d, x; float t; VectorSubtract( c[( i + 1 ) % n], c[i], e ); if ( !VectorNormalize( e, e ) ) continue; VectorSubtract( p, c[i], d ); CrossProduct( e, d, x ); t = DotProduct( x, normal ); if ( t > 0.6 ) left = qtrue; if ( t < -0.6 ) right = qtrue; }
	return !( left && right );
}
static void Even( int i ) {
	const sheet_t *h = &sheets[i]; const float *n = drawSurfaces[i].lightmapVecs[2]; vec3_t u, v; int k, j, q; if ( !Flat( i ) || Round( i ) ) return;
	VectorCopy( drawSurfaces[i].lightmapVecs[0], u ); if ( !VectorNormalize( u, u ) ) return; CrossProduct( n, u, v ); even[i] = malloc( h->width * h->height * sizeof( vec3_t ) );
	for ( k = 0 ; k < h->width * h->height ; k++ ) {
		const sample_t *o = &h->s[k]; double m[6] = { 0 }, r[3][3] = { { 0 } }; float low[3] = { 1e9, 1e9, 1e9 }, high[3] = { -1e9, -1e9, -1e9 }; int a[3], b[3], x, y, z, many = 0; vec3_t from; VectorCopy( h->color[k], even[i][k] ); if ( !o->state ) continue;
		for ( j = 0 ; j < 3 ; j++ ) { a[j] = Cell( o->p[j] - REACH ); b[j] = Cell( o->p[j] + REACH ); } VectorMA( o->p, 1, n, from );
		for ( z = a[2] ; z <= b[2] ; z++ ) for ( y = a[1] ; y <= b[1] ; y++ ) for ( x = a[0] ; x <= b[0] ; x++ ) for ( j = hash[HashOf( x, y, z )] ; j >= 0 ; j = points[j].next ) {
			const point_t *g = &points[j]; vec3_t d, to; double w, s, t, l; VectorSubtract( g->p, o->p, d ); l = DotProduct( d, d ); if ( l >= REACH * REACH || Cell( g->p[0] ) != x || Cell( g->p[1] ) != y || Cell( g->p[2] ) != z ) continue;
			if ( DotProduct( g->n, n ) < 0.9995 || fabs( DotProduct( d, n ) ) > 1 ) continue;
			if ( g->surface != i && !notrace ) { VectorMA( g->p, 1, n, to ); if ( !Clear( from, to, 0, -1, NULL ) ) continue; }
			w = 1 - l / ( REACH * REACH ); w *= w * g->area; s = DotProduct( d, u ) / REACH; t = DotProduct( d, v ) / REACH; many++;
			m[0] += w; m[1] += w * s; m[2] += w * t; m[3] += w * s * s; m[4] += w * s * t; m[5] += w * t * t;
			for ( q = 0 ; q < 3 ; q++ ) { float c = g->color[q]; r[q][0] += w * c; r[q][1] += w * c * s; r[q][2] += w * c * t; if ( c < low[q] ) low[q] = c; if ( c > high[q] ) high[q] = c; } }
		if ( !many || m[0] <= 0 ) continue;
		{	/* the slope is held back a little, so that a few points in a row do not tilt it */
			double e = 0.02 * m[0], A = m[3] + e, B = m[5] + e, d0 = A * B - m[4] * m[4], c0 = m[1] * m[4] - m[2] * A, c1 = m[2] * m[4] - m[1] * B, det = m[0] * d0 + m[1] * c1 + m[2] * c0;
			for ( q = 0 ; q < 3 ; q++ ) { double f = many > 3 && det > 1e-9 * m[0] * m[0] * m[0] ? ( d0 * r[q][0] + c1 * r[q][1] + c0 * r[q][2] ) / det : r[q][0] / m[0]; even[i][k][q] = f < low[q] ? low[q] : f > high[q] ? high[q] : f; } }
	}
}
void EvenWalls( void ) {
	int i, k, max = 0; for ( i = 0 ; i < numDrawSurfaces ; i++ ) if ( Flat( i ) ) max += sheets[i].width * sheets[i].height;
	points = malloc( ( max + 1 ) * sizeof( *points ) ); hash = malloc( HASH * sizeof( int ) ); memset( hash, -1, HASH * sizeof( int ) ); even = calloc( numDrawSurfaces + 1, sizeof( *even ) );
	for ( i = 0 ; i < numDrawSurfaces ; i++ ) { const sheet_t *h = &sheets[i]; const dsurface_t *s = &drawSurfaces[i]; vec3_t c[MAX_POINTS_ON_WINDING], x; int n, pass, had = numPoints; float area; if ( !Flat( i ) || Round( i ) ) continue;
		n = FaceCorners( i, c ); CrossProduct( s->lightmapVecs[0], s->lightmapVecs[1], x ); area = VectorLength( x ); if ( area < 0.01 ) area = 0.01;
		/* only points on the face itself; if there is none, all */
		for ( pass = 0 ; pass < 2 && numPoints == had ; pass++ ) for ( k = 0 ; k < h->width * h->height ; k++ ) { const sample_t *o = &h->s[k]; point_t *g; if ( !o->state || ( !pass && !Inside( c, n, s->lightmapVecs[2], o->p ) ) ) continue;
			g = &points[numPoints]; VectorCopy( o->p, g->p ); VectorCopy( s->lightmapVecs[2], g->n ); VectorCopy( h->color[k], g->color ); g->area = area; g->surface = i; { int *b = &hash[HashOf( Cell( o->p[0] ), Cell( o->p[1] ), Cell( o->p[2] ) )]; g->next = *b; *b = numPoints++; } } }
	RunThreadsOnIndividual( numDrawSurfaces, qfalse, Even );
	for ( i = 0 ; i < numDrawSurfaces ; i++ ) if ( even[i] ) { memcpy( sheets[i].color, even[i], sheets[i].width * sheets[i].height * sizeof( vec3_t ) ); free( even[i] ); }
	free( even ); free( points ); free( hash ); numPoints = 0;
}
