/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * terrain.c -- terrainDef grids, cut into patches of 8 x 8 squares with their detail trees. GPL-2.0-or-later.
 *
 * What EA's compiler writes was worked out from its output. The layout of the detail trees follows OpenMapCompiler's
 * terrain.rs (GPL-2.0-or-later, https://github.com/JotaJazz/OpenMapCompiler).
 */
#include "qbsp.h"
#include "terrain.h"

terrainPlace_t	terrainPlace[MAX_MAP_TERRAIN];
mapTerrain_t	*mapTerrain;
int				numMapTerrain;
static mapTerrain_t **lastTerrain = &mapTerrain;

#define NO_RIGHT	0x1000
#define NO_LEFT		0x2000
#define NO_DETAIL	0x4000
#define DELETE		0x8000

#define MARK_MAXDETAIL	2
#define MARK_NODETAIL	4
#define MARK_NODRAW		32
#define MARK_TRIVIAL	8
#define MARK_IMPORTANT	16

/* "( word word )" -- the marks of one triangle */
static int ParseMarks( void ) {
	int m = 0;
	MatchToken( "(" );
	for ( ;; ) {
		GetToken( qtrue );
		if ( !strcmp( token, ")" ) ) return m;
		if ( !Q_stricmp( token, "nodraw" ) ) m |= MARK_HIDDEN | MARK_NODRAW;
		else if ( !Q_stricmp( token, "invisible" ) ) m |= MARK_HIDDEN;
		else if ( !Q_stricmp( token, "maxdetail" ) ) m |= MARK_MAXDETAIL;
		else if ( !Q_stricmp( token, "nodetail" ) ) m |= MARK_NODETAIL;
		else if ( !Q_stricmp( token, "trivial" ) ) m |= MARK_TRIVIAL;
		else if ( !Q_stricmp( token, "important" ) ) m |= MARK_IMPORTANT;
	}
}

/* Reads a terrainDef; the token itself has been read. Ends after its closing brace. */
void ParseTerrain( void ) {
	mapTerrain_t	*t = calloc( 1, sizeof( *t ) );
	int				i, k, n;
	MatchToken( "{" );
	GetToken( qtrue ); t->width = atoi( token ); GetToken( qtrue ); t->height = atoi( token ); GetToken( qtrue ); t->flags = atoi( token );
	for ( i = 0 ; i < 3 ; i++ ) { GetToken( qtrue ); t->origin[i] = atof( token ); }
	if ( t->width < 9 || t->height < 9 ) Error( "Terrain is too small" );
	n = ( ( t->width - 1 ) / 8 + 1 ) * ( ( t->height - 1 ) / 8 + 1 ); t->cells = calloc( n, sizeof( *t->cells ) );
	MatchToken( "{" );
	for ( i = 0 ; i < n ; i++ ) {
		terrainCell_t *c = &t->cells[i]; float *f[6];
		GetToken( qtrue ); c->hole = atoi( token ); GetToken( qtrue ); c->flag2 = atoi( token );
		MatchToken( "(" ); GetToken( qtrue ); sprintf( c->shader, "textures/%s", token );
		f[0] = &c->shift[0]; f[1] = &c->shift[1]; f[2] = &c->rotate; f[3] = &c->size; f[4] = &c->scale[0]; f[5] = &c->scale[1];
		for ( k = 0 ; k < 6 ; k++ ) { GetToken( qtrue ); *f[k] = atof( token ); }
		GetToken( qtrue ); c->contents = atoi( token ); GetToken( qtrue ); c->surfaceFlags = atoi( token ); GetToken( qtrue ); c->value = atoi( token );
		c->si = ShaderInfoForShader( c->shader ); ParseFaceWords( c->si, &c->words ); MatchToken( ")" );
	}
	MatchToken( "}" ); MatchToken( "{" );
	n = t->width * t->height; t->heights = malloc( n * sizeof( float ) ); t->marks = malloc( n * sizeof( *t->marks ) );
	for ( i = 0 ; i < n ; i++ ) { GetToken( qtrue ); t->heights[i] = atof( token ); t->marks[i][0] = ParseMarks(); t->marks[i][1] = ParseMarks(); }
	MatchToken( "}" ); MatchToken( "}" ); MatchToken( "}" );
	*lastTerrain = t; lastTerrain = &t->next; numMapTerrain++;
}

/*
 * Beside a nodraw triangle all detail is needed. Measured with single marks: in the "even" squares EA takes the other
 * triangle of the square and the neighbors of that one, in the "odd" ones the triangles across from the real neighbors.
 */
static void MarkBesideHoles( mapTerrain_t *t ) {
	static const int at[2][2][3][3] = { { { { 0, 0, 1 }, { -1, 0, 0 }, { 0, 1, 1 } }, { { 0, 0, 0 }, { 0, -1, 0 }, { 1, 0, 1 } } }, { { { 0, 0, 1 }, { 1, 0, 0 }, { 0, 1, 1 } }, { { 0, 0, 0 }, { -1, 0, 1 }, { 0, -1, 0 } } } };
	int x, y, h, i;
	for ( y = 0 ; y < t->height ; y++ ) for ( x = 0 ; x < t->width ; x++ ) for ( h = 0 ; h < 2 ; h++ ) {	/* also the marks of the last row and column, that have no square */
		if ( !( t->marks[y*t->width+x][h] & MARK_NODRAW ) ) continue;
		for ( i = 0 ; i < 3 ; i++ ) {
			const int *a = at[( x + y ) & 1][h][i]; int nx = x + a[0], ny = y + a[1];
			if ( nx < 0 || ny < 0 || nx >= t->width - 1 || ny >= t->height - 1 ) continue;
			t->marks[ny*t->width+nx][a[2]] |= MARK_MAXDETAIL;
		}
	}
}

/* ---- the detail trees ---- */
typedef struct { signed char p[3][2]; } tri_t;	/* long side, long side, tip */
static tri_t	tris[2][2][64];					/* [odd][tree][node], nodes from 1 */
static qboolean	trisReady;

static void SetTri( tri_t *t, int a, int b, int c, int d, int e, int f ) { t->p[0][0] = a; t->p[0][1] = b; t->p[1][0] = c; t->p[1][1] = d; t->p[2][0] = e; t->p[2][1] = f; }
static void MakeTris( void ) {
	int o, r, k; SetTri( &tris[0][0][1], 8, 8, 0, 0, 0, 8 ); SetTri( &tris[0][1][1], 0, 0, 8, 8, 8, 0 ); SetTri( &tris[1][0][1], 8, 0, 0, 8, 8, 8 ); SetTri( &tris[1][1][1], 0, 8, 8, 0, 0, 0 );
	for ( o = 0 ; o < 2 ; o++ ) for ( r = 0 ; r < 2 ; r++ ) for ( k = 1 ; k < 32 ; k++ ) { tri_t *t = &tris[o][r][k]; int mx = ( t->p[0][0] + t->p[1][0] ) / 2, my = ( t->p[0][1] + t->p[1][1] ) / 2; SetTri( &tris[o][r][2*k], t->p[1][0], t->p[1][1], t->p[2][0], t->p[2][1], mx, my ); SetTri( &tris[o][r][2*k+1], t->p[2][0], t->p[2][1], t->p[0][0], t->p[0][1], mx, my ); }
	trisReady = qtrue;
}
/* the squares under the left and right half of a leaf triangle, and which triangle of the square */
static void Halves( const tri_t *t, int h[2][3] ) {
	int i0 = t->p[0][0], j0 = t->p[0][1], i1 = t->p[1][0], j1 = t->p[1][1], i = ( i0 + i1 ) / 2, j = ( j0 + j1 ) / 2;
#define SQ(n,a,b,c) h[n][0] = a, h[n][1] = b, h[n][2] = c
	if ( i0 == i1 ) { if ( j0 <= j1 ) { SQ( 0, i, j, 1 ); SQ( 1, i, j - 1, 0 ); } else { SQ( 0, i - 1, j - 1, 0 ); SQ( 1, i - 1, j, 1 ); } }
	else if ( i0 <= i1 ) { SQ( 0, i, j - 1, 0 ); SQ( 1, i - 1, j - 1, 0 ); } else { SQ( 0, i - 1, j, 1 ); SQ( 1, i, j, 1 ); }
}
static byte (*always)[2][64];	/* per patch: the nodes that are always split because of their own triangles */
static void MakeTrees( int odd, const mapTerrain_t *t, int col, int row, dterraPatch_t *out ) {
	byte (*del)[64] = always[out - dterrain]; int r, k, i, h[2][3], m[2];
	if ( !trisReady ) MakeTris();
	memset( del, 0, 2 * 64 );
	for ( r = 0 ; r < 2 ; r++ ) for ( k = 63 ; k >= 1 ; k-- ) {
		const tri_t *q = &tris[odd][r][k]; int flags = 0, var; float v;
#define HT(n) ( 2.0f * out->heightmap[ q->p[n][1] * 9 + q->p[n][0] ] )	/* the heights as they are written */
		v = fabs( HT( 2 ) - ( HT( 0 ) + HT( 1 ) ) / 2 );
		if ( k >= 32 ) {
			Halves( q, h ); for ( i = 0 ; i < 2 ; i++ ) m[i] = t->marks[ ( row * 8 + h[i][1] ) * t->width + col * 8 + h[i][0] ][ ( h[i][2] ^ 1 ) ^ ( ( h[i][0] + h[i][1] ) & 1 ) ];
			if ( m[0] & MARK_HIDDEN ) flags |= NO_LEFT; if ( m[1] & MARK_HIDDEN ) flags |= NO_RIGHT; if ( m[0] & m[1] & MARK_NODETAIL ) flags |= NO_DETAIL;
			/* trivial, important and nodetail on both halves are stronger than maxdetail */
			del[r][k] = ( ( m[0] | m[1] ) & MARK_MAXDETAIL ) && !( ( m[0] | m[1] ) & ( MARK_TRIVIAL | MARK_IMPORTANT ) ) && !( m[0] & m[1] & MARK_NODETAIL );
			if ( ( m[0] | m[1] ) & MARK_IMPORTANT ) v *= 2; else if ( ( m[0] | m[1] ) & MARK_TRIVIAL ) v /= 2;
			var = ceil( v );
		} else {
			int a = out->vertFlags[r][2*k-1], b = out->vertFlags[r][2*k];
			if ( ( a & ( NO_LEFT | NO_RIGHT ) ) == ( NO_LEFT | NO_RIGHT ) ) flags |= NO_LEFT; if ( ( b & ( NO_LEFT | NO_RIGHT ) ) == ( NO_LEFT | NO_RIGHT ) ) flags |= NO_RIGHT;
			flags |= a & b & NO_DETAIL; del[r][k] = del[r][2*k] || del[r][2*k+1];
			var = ceil( v ); if ( ( a & 0xfff ) > var ) var = a & 0xfff; if ( ( b & 0xfff ) > var ) var = b & 0xfff;
		}
		if ( var > 0xfff ) var = 0xfff;
		out->vertFlags[r][k-1] = flags | var;
	}
}
/* The triangle on the other side of the long side, also in the next patch. */
static unsigned short *Partner( dterraPatch_t *all, int i, int r, int k ) {
	const tri_t *a = &tris[all[i].flags >> 7][r][k], *b; int to = i, dx = 0, dy = 0, r2, k2;
	if ( a->p[0][0] == a->p[1][0] ) { if ( a->p[0][0] == 0 ) to = all[i].iWest, dx = 8; else if ( a->p[0][0] == 8 ) to = all[i].iEast, dx = -8; }
	if ( a->p[0][1] == a->p[1][1] ) { if ( a->p[0][1] == 0 ) to = all[i].iSouth, dy = 8; else if ( a->p[0][1] == 8 ) to = all[i].iNorth, dy = -8; }
	if ( to < 0 ) return NULL;
	for ( r2 = 0 ; r2 < 2 ; r2++ ) for ( k2 = 1 ; k2 < 64 ; k2++ ) {
		b = &tris[all[to].flags >> 7][r2][k2];
		if ( a->p[0][0] + dx == b->p[1][0] && a->p[0][1] + dy == b->p[1][1] && a->p[1][0] + dx == b->p[0][0] && a->p[1][1] + dy == b->p[0][1] ) return &all[to].vertFlags[r2][k2-1];
	}
	return NULL;
}
/* What is always split is split on both sides. What is never split takes that from its partner or parent, in one pass. */
static void SpreadFlags( dterraPatch_t *all, int num ) {
	int i, r, k; unsigned short *f, *o;
	for ( i = 0 ; i < num ; i++ ) for ( r = 0 ; r < 2 ; r++ ) for ( k = 1 ; k < 64 ; k++ ) if ( always[i][r][k] ) { all[i].vertFlags[r][k-1] |= DELETE; if ( ( o = Partner( all, i, r, k ) ) ) *o |= DELETE; }
	for ( i = 0 ; i < num ; i++ ) for ( r = 0 ; r < 2 ; r++ ) for ( k = 1 ; k < 64 ; k++ ) {
		f = &all[i].vertFlags[r][k-1]; o = Partner( all, i, r, k );
		if ( ( o && ( *o & NO_DETAIL ) ) || ( k > 1 && ( all[i].vertFlags[r][k/2-1] & NO_DETAIL ) ) ) *f |= NO_DETAIL;
	}
}

/* Fills all records but shader and lightmap place. Returns their number. */
int MakeTerrainPatches( dterraPatch_t *out, terrainCell_t **cells, vec3_t *mins, vec3_t *maxs ) {
	mapTerrain_t *t; int n = 0, r, c, i, j, a, b, k;
	always = calloc( MAX_MAP_TERRAIN, sizeof( *always ) );
	for ( t = mapTerrain ; t ; t = t->next ) {
		int cols = ( t->width - 1 ) / 8, rows = ( t->height - 1 ) / 8, *num = malloc( ( cols + 2 ) * ( rows + 2 ) * sizeof( int ) );
		MarkBesideHoles( t );
#define NUM(c,r) num[ ( (r) + 1 ) * ( cols + 2 ) + (c) + 1 ]
		for ( i = 0 ; i < ( cols + 2 ) * ( rows + 2 ) ; i++ ) num[i] = -1;
		for ( k = n, r = 0 ; r < rows ; r++ ) for ( c = 0 ; c < cols ; c++ ) if ( !t->cells[ r * ( cols + 1 ) + c ].hole ) NUM( c, r ) = k++;
		for ( r = 0 ; r < rows ; r++ ) for ( c = 0 ; c < cols ; c++ ) {
			terrainCell_t *q = &t->cells[ r * ( cols + 1 ) + c ]; dterraPatch_t *p = &out[n]; float lo = 1e9, hi = -1e9, x, y; int odd = ( c + r ) & 1;
			if ( q->hole ) continue;
			if ( n >= MAX_MAP_TERRAIN ) Error( "MAX_MAP_TERRAIN" );
			memset( p, 0, sizeof( *p ) ); p->flags = odd ? 0x80 : 0; p->lmapScale = 2;
			for ( j = 0 ; j < 9 ; j++ ) for ( i = 0 ; i < 9 ; i++ ) { float h = t->heights[ ( r * 8 + j ) * t->width + c * 8 + i ] + t->origin[2]; if ( h < lo ) lo = h; if ( h > hi ) hi = h; }
			p->iBaseHeight = (short)( floor( lo / 2 ) * 2 );
			if ( hi - lo > 510 ) Error( "Terrain patch at (%d,%d): maximum height variation %f > 510", c, r, hi - lo );
			for ( j = 0 ; j < 9 ; j++ ) for ( i = 0 ; i < 9 ; i++ ) p->heightmap[j*9+i] = (byte)floor( ( t->heights[ ( r * 8 + j ) * t->width + c * 8 + i ] + t->origin[2] - p->iBaseHeight ) / 2 );
			x = t->origin[0] + c * 512; y = t->origin[1] + r * 512; p->x = (signed char)( x / 64 ); p->y = (signed char)( y / 64 );
			for ( a = 0 ; a < 2 ; a++ ) for ( b = 0 ; b < 2 ; b++ ) TerrainTexCoord( q, 8 * ( c + a ), 8 * ( r + b ), p->texCoord[a][b] );
			p->iNorth = NUM( c, r + 1 ); p->iEast = NUM( c + 1, r ); p->iSouth = NUM( c, r - 1 ); p->iWest = NUM( c - 1, r );
			MakeTrees( odd, t, c, r, p );
			cells[n] = q; terrainPlace[n].t = t; terrainPlace[n].col = c; terrainPlace[n].row = r; VectorSet3( mins[n], x, y, lo ); VectorSet3( maxs[n], x + 512, y + 512, hi ); n++;
		}
		free( num );
	}
	SpreadFlags( out, n ); free( always );
	return n;
}
/* EA: scaled first, turned afterwards, with the sine and cosine as floats and without exact ones for 90 degrees */
void TerrainTexCoord( const terrainCell_t *q, int x, int y, float out[2] ) {
	double angle = (int)q->rotate * (double)0.01745329238474369f; float sn = sin( angle ), cs = cos( angle );
	float u = ( ( x * 64 ) / (double)q->scale[0] + (int)q->shift[0] ) / (int)q->size, v = ( -( y * 64 ) / (double)q->scale[1] + (int)q->shift[1] ) / (int)q->size;
	out[0] = (double)u * cs - (double)v * sn; out[1] = (double)v * cs + (double)u * sn;
}
