/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * merge.c -- surfaces that make one convex surface together. GPL-2.0-or-later.
 *
 * id's q3map has only an empty MergeSides. That EA joins surfaces, and which must be the same, was first described by
 * OpenMapCompiler's compile.rs (GPL-2.0-or-later, https://github.com/JotaJazz/OpenMapCompiler). The code here
 * is our own.
 *
 * With --use-legacy-ea-logic this does what EA's program does. By default the parts of it that are clearly mistakes are put
 * right: the slopes of the texture, whole repeats, the cleaning, the search for common edges, and different densities of
 * light points are not mixed.
 *
 * Stored values are floats, everything between is double. No "fast math": infinities and not-a-numbers decide joins.
 */
#include "surf.h"

#define NEAR_EPSILON		0.001
#define CORNER_EPSILON		0.1
#define MAX_JOINED_SIZE		512
#define MAX_OUTLINE			128
#define EDGE_LISTS			1024

/*
 * EA's program cleans, before it joins, only as many surfaces as it has threads, always those with the lowest numbers.
 * It was meant for all. Our own number of threads does not matter here: this is the number that is assumed for EA's.
 */
int mergeCleanFirst = 16;

/* A not-a-number counts as near: it is never greater. */
static qboolean Near( const float *a, const float *b, int n ) {
	int i;
	for ( i = 0 ; i < n ; i++ ) if ( fabs( (double)a[i] - b[i] ) > NEAR_EPSILON ) return qfalse;
	return qtrue;
}
static double Normalize( vec3_t v ) {
	double length = sqrt( (double)v[0]*v[0] + (double)v[1]*v[1] + (double)v[2]*v[2] ), f;
	if ( length == 0 ) return 0;
	f = 1.0 / length; v[0] = v[0] * f; v[1] = v[1] * f; v[2] = v[2] * f;
	return length;
}
static double Dot( const float *a, const float *b ) { return (double)a[0]*b[0] + (double)a[1]*b[1] + (double)a[2]*b[2]; }

/* Drops the corners that lie on the line between their neighbours, in one pass. With EA a sliver may end with two or fewer. */
static void DropCorners( mapDrawSurface_t *ds ) {
	int c = 0, k; vec3_t d, e; float t;
	while ( c < ds->numVerts && ( legacy || ds->numVerts > 3 ) ) {
		int n = ds->numVerts; float *p = ds->verts[(c+n-1)%n].xyz, *q = ds->verts[(c+1)%n].xyz, *at = ds->verts[c].xyz;
		VectorSubtract( at, p, d ); VectorSubtract( q, p, e );
		if ( Normalize( e ) != 0 ) {
			t = Dot( d, e );
			for ( k = 0 ; k < 3 ; k++ ) d[k] = d[k] - t * e[k];
			if ( sqrt( Dot( d, d ) ) < CORNER_EPSILON ) {
				memmove( &ds->verts[c], &ds->verts[c+1], ( n - 1 - c ) * sizeof( drawVert_t ) ); ds->numVerts--;
				continue;
			}
		}
		c++;
	}
}

/*
 * How fast the texture moves along each world axis, taken from the two corners that are closest together on that axis.
 * (It was probably meant to be the farthest.) A distance of 0 gives an infinite slope, or none.
 */
static void Slopes( const mapDrawSurface_t *ds, vec3_t s, vec3_t t ) {
	int a, i, j;
	for ( a = 0 ; a < 3 ; a++ ) {
		float best = 99999, d; s[a] = t[a] = 0;
		for ( i = 0 ; i < ds->numVerts ; i++ ) for ( j = i + 1 ; j < ds->numVerts ; j++ ) {
			const drawVert_t *p = &ds->verts[i], *q = &ds->verts[j];
			d = q->xyz[a] - p->xyz[a];
			if ( !( fabs( d ) < best ) ) continue;
			best = fabs( d ); if ( d == 0 ) d = 0;	/* never -0 */
			s[a] = ( (double)q->st[0] - p->st[0] ) / d; t[a] = ( (double)q->st[1] - p->st[1] ) / d;
		}
	}
}

/* The same as it was meant: how the texture runs in the plane of the surface, from the largest triangle at its first corner. */
static void Gradient( const mapDrawSurface_t *ds, vec3_t s, vec3_t t ) {
	const drawVert_t *o = &ds->verts[0]; double best = 0; int i, j, a;
	VectorClear( s ); VectorClear( t );
	for ( i = 1 ; i < ds->numVerts ; i++ ) for ( j = i + 1 ; j < ds->numVerts ; j++ ) {
		const drawVert_t *p = &ds->verts[i], *q = &ds->verts[j]; double u[3], v[3], uu = 0, uv = 0, vv = 0, det, s1, s2, t1, t2;
		for ( a = 0 ; a < 3 ; a++ ) { u[a] = (double)p->xyz[a] - o->xyz[a]; v[a] = (double)q->xyz[a] - o->xyz[a]; uu += u[a]*u[a]; uv += u[a]*v[a]; vv += v[a]*v[a]; }
		det = uu * vv - uv * uv; if ( det <= best ) continue;
		best = det; s1 = (double)p->st[0] - o->st[0]; s2 = (double)q->st[0] - o->st[0]; t1 = (double)p->st[1] - o->st[1]; t2 = (double)q->st[1] - o->st[1];
		for ( a = 0 ; a < 3 ; a++ ) { s[a] = ( u[a] * ( s1*vv - s2*uv ) + v[a] * ( s2*uu - s1*uv ) ) / det; t[a] = ( u[a] * ( t1*vv - t2*uv ) + v[a] * ( t2*uu - t1*uv ) ) / det; }
	}
}

static qboolean Convex( const drawVert_t *v, int n, const vec3_t normal ) {
	const float *w[MAX_OUTLINE]; int i, m = 0; vec3_t a, b, c;
	for ( i = 0 ; i < n ; i++ ) {
		const float *p = v[(i+n-1)%n].xyz, *at = v[i].xyz, *q = v[(i+1)%n].xyz;
		VectorSubtract( q, at, a ); VectorSubtract( at, p, b ); Normalize( a ); Normalize( b );
		if ( Dot( a, b ) < 0.999 ) w[m++] = at;
	}
	for ( i = 0 ; i < m ; i++ ) {
		VectorSubtract( w[(i+m-1)%m], w[i], a ); VectorSubtract( w[(i+1)%m], w[i], b );
		if ( Normalize( a ) == 0 || Normalize( b ) == 0 ) return qfalse;
		c[0] = (double)a[1]*b[2] - (double)a[2]*b[1]; c[1] = (double)a[2]*b[0] - (double)a[0]*b[2]; c[2] = (double)a[0]*b[1] - (double)a[1]*b[0];
		if ( Dot( c, normal ) < 0 ) return qfalse;
	}
	return qtrue;
}

static qboolean SameCorners( const mapDrawSurface_t *b, int k, const mapDrawSurface_t *o, int m ) {
	return Near( o->verts[m].xyz, b->verts[(k+1)%b->numVerts].xyz, 3 ) && Near( o->verts[(m+1)%o->numVerts].xyz, b->verts[k].xyz, 3 );
}
/* The same place in the picture, whole repeats aside. For EA 0.9999 and 0.0001 are not the same. */
static qboolean SameTexture( const drawVert_t *a, const drawVert_t *b ) {
	float f[2], g[2]; int i;
	if ( !legacy ) { for ( i = 0 ; i < 2 ; i++ ) { double d = (double)a->st[i] - b->st[i]; if ( fabs( d - floor( d + 0.5 ) ) > NEAR_EPSILON ) return qfalse; } return qtrue; }
	for ( i = 0 ; i < 2 ; i++ ) { f[i] = a->st[i] - floor( a->st[i] ); g[i] = b->st[i] - floor( b->st[i] ); }
	return Near( f, g, 2 );
}

static void AddParts( mapDrawSurface_t *to, mapDrawSurface_t *from ) {
	surfExtra_t *t = EXTRA( to ), *f = EXTRA( from ); int n = f->numParts ? f->numParts : 1;
	if ( !t->numParts ) { t->parts = malloc( sizeof( *t->parts ) ); t->parts[0] = to->side; t->numParts = 1; }
	t->parts = realloc( t->parts, ( t->numParts + n ) * sizeof( *t->parts ) );
	if ( f->numParts ) memcpy( t->parts + t->numParts, f->parts, n * sizeof( *t->parts ) ); else t->parts[t->numParts] = from->side;
	t->numParts += n;
}

/* Edge k of b and edge m of o are in the same list. If all fits, o becomes part of b. */
static qboolean Join( mapDrawSurface_t *b, int k, mapDrawSurface_t *o, int m ) {
	int n1 = b->numVerts, n2 = o->numVerts, i, j, n = 0, q = ( k + 1 ) % n1; drawVert_t out[MAX_OUTLINE]; vec3_t bs, bt, os, ot, lo, hi; float ds, dt;
	const float *normal = mapplanes[b->side->planenum].normal;

	if ( !SameCorners( b, k, o, m ) ) return qfalse;
	if ( !SameTexture( &o->verts[m], &b->verts[q] ) || !SameTexture( &o->verts[(m+1)%n2], &b->verts[k] ) ) return qfalse;
	if ( EXTRA( b )->contents != EXTRA( o )->contents || SurfFlags( b ) != SurfFlags( o ) || strcmp( b->shaderInfo->shader, o->shaderInfo->shader ) ) return qfalse;
	if ( Dot( normal, mapplanes[o->side->planenum].normal ) < 0.999f ) return qfalse;
	if ( !legacy && SurfDensity( b ) != SurfDensity( o ) ) return qfalse;
	if ( legacy ) { Slopes( b, bs, bt ); Slopes( o, os, ot ); } else { Gradient( b, bs, bt ); Gradient( o, os, ot ); }
	if ( !Near( bs, os, 3 ) || !Near( bt, ot, 3 ) ) return qfalse;

	if ( n1 + n2 - 2 > MAX_OUTLINE ) Error( "MergeDrawSurfs: more than %i points", MAX_OUTLINE );
	ds = o->verts[(m+1)%n2].st[0] - b->verts[k].st[0]; dt = o->verts[(m+1)%n2].st[1] - b->verts[k].st[1];
	for ( i = q ? 0 : 1 ; i < k ; i++ ) out[n++] = b->verts[i];
	for ( j = 0 ; j < n2 ; j++ ) { out[n] = o->verts[(m+1+j)%n2]; out[n].st[0] = out[n].st[0] - ds; out[n].st[1] = out[n].st[1] - dt; n++; }
	for ( i = k + 2 ; i < n1 ; i++ ) out[n++] = b->verts[i];

	ClearBounds( lo, hi ); for ( i = 0 ; i < n ; i++ ) AddPointToBounds( out[i].xyz, lo, hi );
	for ( i = 0 ; i < 3 ; i++ ) if ( (double)hi[i] - lo[i] > MAX_JOINED_SIZE ) return qfalse;
	if ( !Convex( out, n, normal ) ) return qfalse;

	free( b->verts ); b->verts = malloc( n * sizeof( *out ) ); memcpy( b->verts, out, n * sizeof( *out ) ); b->numVerts = n;
	AddParts( b, o );
	DropCorners( b );
	return qtrue;
}

/* ---- the lists of edges ---- */
typedef struct { int surf, edge; } edgeRef_t;
typedef struct { edgeRef_t *e; int num, max; } edgeList_t;
static edgeList_t lists[EDGE_LISTS];

static unsigned Rand( int n ) { return ( ( (unsigned)n * 214013u + 2531011u ) >> 16 ) & 0x7fff; }	/* the first number after srand( n ) */
static edgeList_t *ListFor( const mapDrawSurface_t *ds, int k ) {
	const float *a = ds->verts[k].xyz, *b = ds->verts[(k+1)%ds->numVerts].xyz;
	/* EA cuts the sums off, so 111.9999 and 112 do not meet. The corners are on whole eighths of a unit. */
	if ( !legacy ) return &lists[( 3 * Rand( (int)floor( ( (double)a[0] + b[0] ) * 8 + 0.5 ) ) + 7 * Rand( (int)floor( ( (double)a[1] + b[1] ) * 8 + 0.5 ) ) + 5 * Rand( (int)floor( ( (double)a[2] + b[2] ) * 8 + 0.5 ) ) ) & ( EDGE_LISTS - 1 )];
	return &lists[( 3 * Rand( (int)( (double)a[0] + b[0] ) ) + 7 * Rand( (int)( (double)a[1] + b[1] ) ) + 5 * Rand( (int)( (double)a[2] + b[2] ) ) ) & ( EDGE_LISTS - 1 )];
}
/* Sorted by surface and edge, the greatest last: EA enters them one after the other and looks from the last one on. */
static void Enter( mapDrawSurface_t *d, int s ) {
	int k, i;
	if ( d[s].patch ) return;
	for ( k = 0 ; k < d[s].numVerts ; k++ ) {
		edgeList_t *l = ListFor( &d[s], k );
		if ( l->num == l->max ) { l->max = l->max ? l->max * 2 : 64; l->e = realloc( l->e, l->max * sizeof( *l->e ) ); }
		for ( i = l->num++ ; i > 0 && ( l->e[i-1].surf > s || ( l->e[i-1].surf == s && l->e[i-1].edge > k ) ) ; i-- ) l->e[i] = l->e[i-1];
		l->e[i].surf = s; l->e[i].edge = k;
	}
}
static void Remove( mapDrawSurface_t *d, int s ) {
	int k, i, n;
	if ( d[s].patch ) return;
	for ( k = 0 ; k < d[s].numVerts ; k++ ) { edgeList_t *l = ListFor( &d[s], k ); for ( n = 0, i = 0 ; i < l->num ; i++ ) if ( l->e[i].surf != s ) l->e[n++] = l->e[i]; l->num = n; }
}
/* What surface s now is may fit those after it. */
static void Wake( mapDrawSurface_t *d, int s, byte *awake ) {
	int k, i;
	awake[s] = 1; if ( d[s].patch ) return;
	for ( k = 0 ; k < d[s].numVerts ; k++ ) { edgeList_t *l = ListFor( &d[s], k ); for ( i = l->num - 1 ; i >= 0 && l->e[i].surf > s ; i-- ) if ( SameCorners( &d[l->e[i].surf], l->e[i].edge, &d[s], k ) ) awake[l->e[i].surf] = 1; }
}

/*
 * Every surface looks edge by edge among the edges of those before it, the latest first. After each success all starts
 * again from the first surface. What failed once fails again until one of the two changes, so only surfaces that have
 * something new before them are looked at ("awake"), always the lowest first: the result is the same.
 */
void MergeDrawSurfs( entity_t *e ) {
	int first = e->firstDrawSurf, n = numMapDrawSurfs - first, i, k, m, j, last, joined = 0; mapDrawSurface_t *d = &mapDrawSurfs[first]; byte *awake;

	/* for later models EA cleans the same low numbers again: they are the world's, and written by then */
	if ( !legacy ) { for ( i = 0 ; i < n ; i++ ) if ( !d[i].patch ) DropCorners( &d[i] ); }
	else if ( !first ) for ( i = 0 ; i < mergeCleanFirst && i < n ; i++ ) if ( !d[i].patch ) DropCorners( &d[i] );

	for ( i = 0 ; i < EDGE_LISTS ; i++ ) lists[i].num = 0;
	awake = malloc( n + 1 ); memset( awake, 1, n + 1 );
	for ( i = 0 ; i < n ; i++ ) Enter( d, i );
	for ( i = 0 ; i < n ; ) {
		if ( !awake[i] || d[i].patch ) { i++; continue; }
		for ( j = -1, k = 0 ; k < d[i].numVerts && j < 0 ; k++ ) {
			edgeList_t *l = ListFor( &d[i], k );
			for ( m = l->num - 1 ; m >= 0 ; m-- ) {
				edgeRef_t r = l->e[m]; mapDrawSurface_t old;
				if ( r.surf >= i || !SameCorners( &d[i], k, &d[r.surf], r.edge ) ) continue;
				old = d[i]; old.verts = malloc( old.numVerts * sizeof( drawVert_t ) ); memcpy( old.verts, d[i].verts, old.numVerts * sizeof( drawVert_t ) );
				if ( Join( &d[i], k, &d[r.surf], r.edge ) ) {	/* its edges leave the lists as they were before */
					int f = d[i].numVerts; drawVert_t *v = d[i].verts; j = r.surf;
					d[i].verts = old.verts; d[i].numVerts = old.numVerts; Remove( d, i ); d[i].verts = v; d[i].numVerts = f;
				}
				free( old.verts );
				if ( j >= 0 ) break;
			}
		}
		if ( j < 0 ) { awake[i++] = 0; continue; }
		joined++; last = n - 1; Remove( d, j ); if ( last != i && last != j ) Remove( d, last );
		if ( last != j ) { d[j] = d[last]; surfExtra[first+j] = surfExtra[first+last]; }
		memset( &d[last], 0, sizeof( *d ) ); memset( &surfExtra[first+last], 0, sizeof( surfExtra_t ) ); numMapDrawSurfs--; n--;
		Enter( d, j ); if ( i != last ) Enter( d, i );
		Wake( d, j, awake ); if ( i != last ) Wake( d, i, awake );
		i = j;	/* nothing before it has changed */
	}
	free( awake );
	_printf( "%6i surfaces joined\n", joined );
}
