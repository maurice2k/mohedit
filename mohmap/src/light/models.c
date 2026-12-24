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
/* models.c -- the light on the vertices of static models. The rules follow OpenMapCompiler's models.rs
 * (GPL-2.0-or-later); the file formats are from OpenMoHAA's GPL sources. */
#include "light.h"

typedef struct { vec3_t p, n; } mvert_t;
typedef struct { int first, count, tris; int (*t)[3]; } msurf_t;
typedef struct { char name[128]; int num, numSurfs; mvert_t *v; msurf_t *s; } mesh1_t;	/* num -1: cannot be read */
typedef struct { byte *d; int len; } file_t;
typedef struct { char name[32]; double axis[3][3], at[3]; } bone_t;
void AnglesToAxis( const vec3_t angles, vec3_t axis[3] );
static mesh1_t *known; static int numKnown;

static int Int( const file_t *f, int o ) { return o < 0 || o + 4 > f->len ? 0 : *(int *)( f->d + o ); }
static float Flt( const file_t *f, int o ) { return o < 0 || o + 4 > f->len ? 0 : *(float *)( f->d + o ); }
static const char *Str( const file_t *f, int o ) { return o < 0 || o + 32 > f->len ? "" : (const char *)f->d + o; }
/* the first frame's values of a channel */
static qboolean Channel( const file_t *skc, const char *bone, const char *what, double *out ) {
	int i, k, n = Int( skc, 36 ), names = Int( skc, 40 ), first = Int( skc, 92 ); char want[72]; snprintf( want, sizeof( want ), "%s %s", bone, what );
	for ( i = 0 ; i < n ; i++ ) if ( !strncmp( Str( skc, names + 32 * i ), want, 32 ) ) { for ( k = 0 ; k < 4 ; k++ ) out[k] = Flt( skc, first + 16 * i + 4 * k ); return qtrue; } return qfalse;
}
static void Turn( const bone_t *b, const double *v, double *out ) { double r[3]; int k; for ( k = 0 ; k < 3 ; k++ ) r[k] = b->axis[0][k] * v[0] + b->axis[1][k] * v[1] + b->axis[2][k] * v[2]; for ( k = 0 ; k < 3 ; k++ ) out[k] = r[k]; }
static int Bones( const file_t *skd, const file_t *skc, bone_t *out, qboolean old ) {	/* old: .skb, with the parent as a number and no places of its own */
	int i, j, k, n = Int( skd, 76 ), o = Int( skd, 80 ); if ( n > 200 ) return 0;
	for ( i = 0 ; i < n ; i++ ) { bone_t *b = &out[i], own; const bone_t *up = NULL; double q[4] = { 0, 0, 0, 1 }, x, y, z, w, p[4] = { 0, 0, 0, 0 }; int up1 = Int( skd, o ); const char *parent = old ? up1 >= 0 && up1 < i ? out[up1].name : "" : Str( skd, o + 32 ); int type = old ? 1 : Int( skd, o + 64 );
		strncpy( b->name, Str( skd, old ? o + 8 : o ), 31 ); b->name[31] = 0; Channel( skc, b->name, "rot", q ); if ( type == 0 ) for ( k = 0 ; k < 3 ; k++ ) p[k] = Flt( skd, o + Int( skd, o + 68 ) + 4 * k ); else Channel( skc, b->name, "pos", p );
		x = q[0]; y = q[1]; z = q[2]; w = q[3]; own.axis[0][0] = 1 - 2 * ( y*y + z*z ); own.axis[0][1] = 2 * ( x*y - w*z ); own.axis[0][2] = 2 * ( x*z + w*y ); own.axis[1][0] = 2 * ( x*y + w*z ); own.axis[1][1] = 1 - 2 * ( x*x + z*z ); own.axis[1][2] = 2 * ( y*z - w*x ); own.axis[2][0] = 2 * ( x*z - w*y ); own.axis[2][1] = 2 * ( y*z + w*x ); own.axis[2][2] = 1 - 2 * ( x*x + y*y );
		for ( j = 0 ; j < i ; j++ ) if ( !strncmp( out[j].name, parent, 31 ) ) { up = &out[j]; break; }
		if ( up ) { for ( k = 0 ; k < 3 ; k++ ) Turn( up, own.axis[k], b->axis[k] ); Turn( up, p, b->at ); for ( k = 0 ; k < 3 ; k++ ) b->at[k] += up->at[k]; } else { memcpy( b->axis, own.axis, sizeof( own.axis ) ); for ( k = 0 ; k < 3 ; k++ ) b->at[k] = p[k]; }
		o += old ? 72 : Int( skd, o + 80 ); }
	return n;
}
/* EA's tool simplifies the model step by step as the game does for far away ones, without using the result; its triangles are in
 * another order afterwards. That order counts in FillHidden. */
static void Reorder( const file_t *f, int s, msurf_t *q ) {
	int n = q->count, active = q->tris, k = n - 1, i, *m = malloc( ( n + 1 ) * sizeof( int ) ), to = s + Int( f, s + 88 ), index = s + Int( f, s + 96 ); for ( i = 0 ; i < n ; i++ ) m[i] = i;
	for ( ; k > 1 ; k-- ) { while ( k > 1 && Int( f, index + 4 * ( k - 1 ) ) == Int( f, index + 4 * k ) ) k--; for ( i = k ; i < n ; i++ ) { int c = Int( f, to + 4 * i ); m[i] = c >= 0 && c < n ? m[c] : 0; }
		for ( i = 0 ; i < active ; ) { int a = m[q->t[i][0]], b = m[q->t[i][1]], c = m[q->t[i][2]], x[3]; if ( a != b && b != c && a != c ) { i++; continue; } active--; memcpy( x, q->t[i], sizeof( x ) ); memcpy( q->t[i], q->t[active], sizeof( x ) ); memcpy( q->t[active], x, sizeof( x ) ); } }
	free( m );
}
static mesh1_t *Load( const char *name ) {
	int i, j, k, len, s, n = 0, max = 0, bones, numLeafy = 0, plant, old; vec3_t shift = { 0, 0, 0 }; mesh1_t *m; char path[512], folder[256] = "", anim[128] = "", model[128] = "", leafy[64][32]; void *buf; float scale = 1; file_t skd = { 0 }, skc = { 0 }; static bone_t bone[200]; const char *q; char *o;
	for ( i = 0 ; i < numKnown ; i++ ) if ( !strcmp( known[i].name, name ) ) return &known[i];
	known = realloc( known, ( numKnown + 1 ) * sizeof( *known ) ); m = &known[numKnown++]; memset( m, 0, sizeof( *m ) ); strcpy( m->name, name ); m->num = -1;
	o = path; if ( Q_strncasecmp( name, "models", 6 ) ) { strcpy( path, "models/" ); o += 7; } for ( q = name ; *q ; q++ ) if ( !( *q == '/' && o > path && o[-1] == '/' ) ) *o++ = *q; *o = 0;
	len = FS_ReadFile( path, &buf ); if ( len <= 0 ) return m; ParseFromMemory( buf, len );
	while ( GetToken( qtrue ) ) {
		if ( !Q_stricmp( token, "path" ) && TokenAvailable() ) { GetToken( qfalse ); strncpy( folder, token, 255 ); } else if ( !Q_stricmp( token, "scale" ) && TokenAvailable() ) { GetToken( qfalse ); scale = atof( token ); }
		else if ( !Q_stricmp( token, "origin" ) && TokenAvailable() ) { for ( k = 0 ; k < 3 && TokenAvailable() ; k++ ) { GetToken( qfalse ); shift[k] = atof( token ); } }
		else if ( !Q_stricmp( token, "idle" ) && !anim[0] && TokenAvailable() ) { GetToken( qfalse ); strncpy( anim, token, 127 ); } else if ( !Q_stricmp( token, "skelmodel" ) && TokenAvailable() ) { GetToken( qfalse ); if ( !model[0] ) strncpy( model, token, 127 ); }
		else if ( !Q_stricmp( token, "surface" ) && TokenAvailable() ) { char sn[32]; GetToken( qfalse ); strncpy( sn, token, 31 ); sn[31] = 0; if ( TokenAvailable() ) { GetToken( qfalse ); if ( !Q_stricmp( token, "shader" ) && TokenAvailable() ) { GetToken( qfalse ); if ( numLeafy < 64 && ShaderInfoForShader( token )->twoSided ) strcpy( leafy[numLeafy++], sn ); } } }
	}
	if ( !model[0] || !anim[0] ) return m; snprintf( path, sizeof( path ), "%s/%s", folder, model ); skd.len = FS_ReadFile( path, (void **)&skd.d ); snprintf( path, sizeof( path ), "%s/%s", folder, anim ); skc.len = FS_ReadFile( path, (void **)&skc.d );
	if ( skd.len < 100 || skc.len < 100 || ( !( old = !memcmp( skd.d, "SKL ", 4 ) && ( Int( &skd, 4 ) == 3 || Int( &skd, 4 ) == 4 ) ) && ( memcmp( skd.d, "SKMD", 4 ) || Int( &skd, 4 ) != 5 ) ) || memcmp( skc.d, "SKAN", 4 ) || Int( &skc, 4 ) != 13 ) return m;
	bones = Bones( &skd, &skc, bone, old ); { char low[128]; for ( k = 0 ; name[k] && k < 127 ; k++ ) low[k] = tolower( name[k] ); low[k] = 0; plant = strstr( low, "tree_" ) || strstr( low, "bush_" ); }
	for ( s = Int( &skd, 84 ), i = 0 ; i < Int( &skd, 72 ) ; i++, s += Int( &skd, s + 92 ) ) {
		int count = Int( &skd, s + 72 ), v = s + Int( &skd, s + 84 ), leaf = 0, first = n, tris = Int( &skd, s + 68 ), ix = s + Int( &skd, s + 80 ); if ( plant ) for ( k = 0 ; k < numLeafy ; k++ ) if ( !Q_strncasecmp( leafy[k], Str( &skd, s + 4 ), 31 ) ) leaf = 1;
		if ( count < 0 || n + count > 32767 ) return m; if ( n + count > max ) { max = n + count; m->v = realloc( m->v, max * sizeof( mvert_t ) ); }
		for ( j = 0 ; j < count ; j++ ) { int weights = Int( &skd, v + 20 ), w = old ? v + 24 : v + 28 + 16 * Int( &skd, v + 24 ), b = Int( &skd, w ); double a[3], r[3]; mvert_t *t = &m->v[n++]; if ( b < 0 || b >= bones ) return m;
			for ( k = 0 ; k < 3 ; k++ ) a[k] = Flt( &skd, w + 8 + 4 * k ); Turn( &bone[b], a, r ); for ( k = 0 ; k < 3 ; k++ ) t->p[k] = ( r[k] + bone[b].at[k] ) * scale + shift[k]; for ( k = 0 ; k < 3 ; k++ ) a[k] = Flt( &skd, v + 4 * k ); Turn( &bone[b], a, r ); for ( k = 0 ; k < 3 ; k++ ) t->n[k] = r[k]; v = w + 20 * weights; }
		{ msurf_t *q; m->s = realloc( m->s, ( m->numSurfs + 1 ) * sizeof( *m->s ) ); q = &m->s[m->numSurfs++]; q->first = first; q->count = count; q->tris = tris < 0 ? 0 : tris; q->t = malloc( ( q->tris + 1 ) * sizeof( *q->t ) );
		for ( j = 0 ; j < q->tris ; j++ ) for ( k = 0 ; k < 3 ; k++ ) { int c = Int( &skd, ix + 4 * ( 3 * j + k ) ); q->t[j][k] = c < 0 || c >= count ? 0 : c; }
		/* leafs of trees and bushes look away from the middle of the triangles around them */
		if ( leaf ) { double (*sum)[4] = calloc( count + 1, sizeof( *sum ) ); int c; for ( j = 0 ; j < q->tris ; j++ ) for ( k = 0 ; k < 3 ; k++ ) for ( c = 0 ; c < 3 ; c++ ) { double *o = sum[q->t[j][k]]; const float *p = m->v[first + q->t[j][c]].p; o[0] += p[0]; o[1] += p[1]; o[2] += p[2]; o[3]++; }
			for ( j = 0 ; j < count ; j++ ) if ( sum[j][3] ) { vec3_t d; for ( k = 0 ; k < 3 ; k++ ) d[k] = m->v[first + j].p[k] - sum[j][k] / sum[j][3]; VectorNormalize( d, m->v[first + j].n ); } free( sum ); }
		if ( !old ) Reorder( &skd, s, q ); }
	}
	free( skd.d ); free( skc.d ); m->num = n; return m;
}
static mesh1_t **meshes; static byte **results;
/* Corners in solid get the mean of the free corners of a triangle and count as free from then on, but in later means they still
 * have their own colour. */
static void FillHidden( const msurf_t *s, const vec3_t *own, vec3_t *out, byte *ok ) {
	int i, k, n; for ( i = 0 ; i < s->tris ; i++ ) { vec3_t sum = { 0, 0, 0 }; for ( n = k = 0 ; k < 3 ; k++ ) if ( ok[s->t[i][k]] ) { VectorAdd( sum, own[s->t[i][k]], sum ); n++; } if ( !n || n == 3 ) continue; VectorScale( sum, 1.0 / n, sum ); for ( k = 0 ; k < 3 ; k++ ) if ( !ok[s->t[i][k]] ) VectorCopy( sum, out[s->t[i][k]] ); for ( k = 0 ; k < 3 ; k++ ) ok[s->t[i][k]] = 1; }
}
static void LightModel( int num ) {
	const dstaticModel_t *m = &dstatics[num]; const mesh1_t *q = meshes[num]; vec3_t axis[3], *own, *fin; byte *ok, *out; int i, k; if ( !q || q->num <= 0 ) return;
	AnglesToAxis( m->angles, axis ); own = malloc( q->num * sizeof( vec3_t ) ); fin = malloc( q->num * sizeof( vec3_t ) ); ok = malloc( q->num ); out = malloc( q->num * 3 );
	for ( i = 0 ; i < q->num ; i++ ) { const mvert_t *v = &q->v[i]; vec3_t p, n, c, b; int leaf; for ( k = 0 ; k < 3 ; k++ ) { p[k] = m->origin[k] + m->scale * ( v->p[0] * axis[0][k] + v->p[1] * axis[1][k] + v->p[2] * axis[2][k] ); n[k] = v->n[0] * axis[0][k] + v->n[1] * axis[1][k] + v->n[2] * axis[2][k]; }	/* not normalized: some models have shorter normals, and less light for it */
		leaf = LeafAt( p ); ok[i] = dleafs[leaf].cluster != -1; LightingAtSample( p, n, leaf, c ); if ( bounces > 0 && HaveVis() ) { BouncedVertex( p, n, leaf, b ); VectorAdd( c, b, c ); } for ( k = 0 ; k < 3 ; k++ ) own[i][k] = 2 * c[k] + ambientColor[k]; VectorCopy( own[i], fin[i] ); }
	for ( i = 0 ; i < q->numSurfs ; i++ ) FillHidden( &q->s[i], own + q->s[i].first, fin + q->s[i].first, ok + q->s[i].first ); for ( i = 0 ; i < q->num ; i++ ) ColorToBytes( fin[i], out + 3 * i, 255 );
	results[num] = out; free( own ); free( fin ); free( ok );
}
void LightModels( void ) {
	int i; meshes = calloc( numStaticModels + 1, sizeof( *meshes ) ); results = calloc( numStaticModels + 1, sizeof( *results ) );
	for ( i = 0 ; i < numStaticModels ; i++ ) Load( dstatics[i].model ); for ( i = 0 ; i < numStaticModels ; i++ ) meshes[i] = Load( dstatics[i].model );
	RunThreadsOnIndividual( numStaticModels, qfalse, LightModel ); numStaticData = 0;
	for ( i = 0 ; i < numStaticModels ; i++ ) { int n = results[i] ? meshes[i]->num : 0; dstatics[i].firstVertexData = numStaticData; dstatics[i].numVertexData = n; if ( n ) memcpy( dstaticdata + numStaticData, results[i], n * 3 ); numStaticData += n * 3; }
}
