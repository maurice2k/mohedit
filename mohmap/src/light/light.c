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
/* light.c -- mohmap -light: id Software's q3map light.c, with MOHlight's rules, partly learned from
 * OpenMapCompiler (GPL-2.0-or-later, omc-mohaa-light). */
#include "light.h"

int			numLights, bounces = 8; elight_t *lights;
qboolean	fast, extra, notrace, extraGrid, haveDiffuse, haveSun, noGrid; static qboolean noDiffuse; vec3_t ambientColor; static vec3_t sunColor, sunDirection, sunDiffuse;
float		radScale = 0.45, attenuation = 0.035, chop = 96, minChop = 64; static float pointScale = 7500, areaScale = 0.25;
vec3_t		*surfaceOrigin;
extern qboolean fullSky, noSurfShadows, noCurveShadows, noPatchShadows;
#define LINEAR_SCALE	( 1.0 / 8000 )
#define DIFFUSE_SCALE	( 2.3 / 92 )

static const vec3_t skyDirs[92] = {
	{ 0.0f, 0.0f, 1.0f }, { 0.894427f, 0.0f, 0.447214f }, { 0.276393f, 0.850651f, 0.447214f }, { -0.723607f, 0.525731f, 0.447214f },
	{ -0.723607f, -0.525731f, 0.447214f }, { 0.276393f, -0.850651f, 0.447214f }, { 0.723607f, 0.525731f, -0.447214f }, { -0.276393f, 0.850651f, -0.447214f },
	{ -0.894427f, 0.0f, -0.447214f }, { -0.276393f, -0.850651f, -0.447214f }, { 0.723607f, -0.525731f, -0.447214f }, { 0.0f, 0.0f, -1.0f },
	{ 0.348482f, 0.0f, 0.937315f }, { 0.678526f, 0.0f, 0.734576f }, { 0.107687f, 0.331427f, 0.937315f }, { 0.209676f, 0.645317f, 0.734576f },
	{ -0.281928f, 0.204833f, 0.937315f }, { -0.54894f, 0.398828f, 0.734576f }, { -0.281928f, -0.204833f, 0.937315f }, { -0.548939f, -0.398828f, 0.734576f },
	{ 0.107687f, -0.331427f, 0.937315f }, { 0.209676f, -0.645317f, 0.734576f }, { 0.787855f, 0.33614f, 0.516037f }, { 0.563148f, 0.645422f, 0.516037f },
	{ -0.076227f, 0.853168f, 0.516037f }, { -0.43981f, 0.735032f, 0.516037f }, { -0.834966f, 0.191147f, 0.516037f }, { -0.834966f, -0.191147f, 0.516037f },
	{ -0.43981f, -0.735032f, 0.516037f }, { -0.076227f, -0.853168f, 0.516037f }, { 0.563148f, -0.645422f, 0.516037f }, { 0.787855f, -0.33614f, 0.516037f },
	{ 0.96405f, 0.207753f, 0.16567f }, { 0.902047f, 0.398579f, -0.16567f }, { 0.100323f, 0.981065f, 0.16567f }, { -0.100324f, 0.981065f, -0.16567f },
	{ -0.902047f, 0.398579f, 0.16567f }, { -0.96405f, 0.207752f, -0.16567f }, { -0.657819f, -0.73473f, 0.16567f }, { -0.495492f, -0.852667f, -0.16567f },
	{ 0.495492f, -0.852667f, 0.16567f }, { 0.657819f, -0.73473f, -0.16567f }, { 0.96405f, -0.207752f, 0.16567f }, { 0.902047f, -0.398579f, -0.16567f },
	{ 0.495492f, 0.852667f, 0.16567f }, { 0.657819f, 0.73473f, -0.16567f }, { -0.657819f, 0.73473f, 0.16567f }, { -0.495492f, 0.852667f, -0.16567f },
	{ -0.902047f, -0.398579f, 0.16567f }, { -0.96405f, -0.207752f, -0.16567f }, { 0.100324f, -0.981065f, 0.16567f }, { -0.100323f, -0.981065f, -0.16567f },
	{ 0.43981f, 0.735032f, -0.516037f }, { 0.076227f, 0.853168f, -0.516037f }, { -0.563148f, 0.645422f, -0.516037f }, { -0.787855f, 0.33614f, -0.516037f },
	{ -0.787855f, -0.33614f, -0.516037f }, { -0.563148f, -0.645422f, -0.516037f }, { 0.076227f, -0.853168f, -0.516037f }, { 0.43981f, -0.735032f, -0.516037f },
	{ 0.834966f, -0.191147f, -0.516037f }, { 0.834966f, 0.191147f, -0.516037f }, { 0.281928f, 0.204833f, -0.937315f }, { 0.548939f, 0.398828f, -0.734576f },
	{ -0.107687f, 0.331427f, -0.937315f }, { -0.209676f, 0.645317f, -0.734576f }, { -0.348482f, 0.0f, -0.937315f }, { -0.678526f, 0.0f, -0.734576f },
	{ -0.107687f, -0.331427f, -0.937315f }, { -0.209676f, -0.645317f, -0.734576f }, { 0.281928f, -0.204833f, -0.937315f }, { 0.54894f, -0.398828f, -0.734576f },
	{ 0.487302f, 0.354046f, 0.79824f }, { -0.186133f, 0.572858f, 0.79824f }, { -0.602339f, 0.0f, 0.79824f }, { -0.186133f, -0.572858f, 0.79824f },
	{ 0.487303f, -0.354046f, 0.79824f }, { 0.983342f, 0.0f, -0.181764f }, { 0.303869f, 0.935214f, -0.181765f }, { -0.795541f, 0.577994f, -0.181764f },
	{ -0.79554f, -0.577994f, -0.181764f }, { 0.30387f, -0.935214f, -0.181764f }, { 0.795541f, 0.577994f, 0.181764f }, { -0.30387f, 0.935214f, 0.181764f },
	{ -0.983342f, 0.0f, 0.181765f }, { -0.303869f, -0.935214f, 0.181764f }, { 0.795541f, -0.577994f, 0.181764f }, { 0.186133f, 0.572858f, -0.79824f },
	{ -0.487303f, 0.354046f, -0.79824f }, { -0.487302f, -0.354046f, -0.79824f }, { 0.186133f, -0.572858f, -0.79824f }, { 0.602339f, 0.0f, -0.79824f },
};
static int skyList[92], numSky; static float skyFactor;

typedef struct { winding_t *w; vec3_t normal, lamp, color; float dist; int leaf, leafLamp; qboolean twoSided; } area_t; static area_t *areas; static int numAreas;
typedef struct { int leaf, num; } source_t; static source_t *sources; static int numSources;	/* num < 0: area -num - 1. In the order of the leafs */

static qboolean HasKey( const entity_t *e, const char *k ) { return ValueForKey( e, k )[0] != 0; }
static void ColorOf( const char *s, vec3_t c ) { float m; c[0] = c[1] = c[2] = 0; sscanf( s, "%f %f %f", &c[0], &c[1], &c[2] ); m = c[0]; if ( c[1] > m ) m = c[1]; if ( c[2] > m ) m = c[2]; if ( m <= 0 ) { c[0] = c[1] = c[2] = 1; return; } { float s = 1.0 / m; VectorScale( c, s, c ); } }
static void Forward( const vec3_t a, vec3_t out ) { double p = a[0] * Q_PI / 180, y = a[1] * Q_PI / 180; out[0] = cos( p ) * cos( y ); out[1] = cos( p ) * sin( y ); out[2] = -sin( p ); }
/* EA's directions and slopes of spotlights look as if they had been written as text with six decimals */
static float SixDecimals( double v ) { char t[64]; sprintf( t, "%f", v ); return atof( t ); }

static void CreateEntityLights( void ) {
	int i, j; lights = calloc( num_entities + 1, sizeof( *lights ) );
	for ( i = 0 ; i < num_entities ; i++ ) {
		const entity_t *e = &entities[i]; const char *cn = ValueForKey( e, "classname" ), *target; elight_t *l; int flags; float radius, cone, r; vec3_t v; qboolean light = !Q_strncasecmp( cn, "light", 5 );
		if ( !light && Q_stricmp( cn, "entity_light" ) ) continue;
		l = &lights[numLights++]; flags = FloatForKey( e, "spawnflags" ); l->linear = flags & 1; l->sphere = !( flags & 2 ) && !FloatForKey( e, "no_entity_light" ) && ( !Q_stricmp( cn, "light" ) || !light ); l->needsTrace = flags & 4 || FloatForKey( e, "entity_trace" ); l->lightmap = light && !( flags & 8 );
		GetVectorForKey( e, "origin", l->origin ); l->intensity = FloatForKey( e, "light" ); if ( !l->intensity ) l->intensity = FloatForKey( e, "_light" ); if ( !l->intensity ) l->intensity = 300;
		ColorOf( ValueForKey( e, "_color" ), l->color ); GetVectorForKey( e, "_color", l->rawColor ); if ( !l->rawColor[0] && !l->rawColor[1] && !l->rawColor[2] ) l->rawColor[0] = l->rawColor[1] = l->rawColor[2] = 1;
		l->photons = (int)( l->intensity * pointScale ); l->falloff = FloatForKey( e, "falloff" ); if ( !l->falloff ) l->falloff = 1; radius = FloatForKey( e, "radius" ); if ( !radius ) radius = 64; cone = FloatForKey( e, "spot_angle" );
		/* overbright_range moves the distance where the light is 255 and keeps the one where it is 40 */
		r = FloatForKey( e, "overbright_range" ); if ( r <= 0 ) r = 1; if ( r > 2.5 ) r = 2.5; { float f = 1.524876 / ( 2.524876 - r ); l->strength = 1.0 / ( f * f ) * l->photons; l->extra = ( 1 - r ) * sqrt( fabs( l->intensity * pointScale ) ) * 0.1036896; if ( r == 1 ) { l->strength = l->photons; l->extra = 0; } }
		if ( HasKey( e, "spot_angle" ) ) { if ( cone <= 0 ) cone = 1; if ( cone > 89 ) cone = 89; } else cone = 0;
		target = ValueForKey( e, "target" );
		if ( HasKey( e, "angles" ) ) { GetVectorForKey( e, "angles", v ); Forward( v, l->normal ); for ( j = 0 ; j < 3 ; j++ ) l->normal[j] = SixDecimals( l->normal[j] ); l->spot = qtrue; l->radiusByDist = SixDecimals( cone ? tan( cone * Q_PI / 180 ) : ( radius + 16 ) / 64 ); }
		else if ( target[0] ) for ( j = 0 ; j < num_entities ; j++ ) if ( !strcmp( ValueForKey( &entities[j], "targetname" ), target ) ) { float dist; GetVectorForKey( &entities[j], "origin", v ); VectorSubtract( v, l->origin, l->normal ); dist = VectorNormalize( l->normal, l->normal ); if ( dist ) { l->spot = qtrue; l->radiusByDist = cone ? tan( cone * Q_PI / 180 ) : ( radius + 16 ) / dist; } break; }
		l->leaf = LeafAt( l->origin );
	}
}
/* a single character does not count: a quirk of EA's */
static const char *WorldKey( const char *k ) { const char *s = ValueForKey( &entities[0], k ); return strlen( s ) > 1 ? s : ""; }
static qboolean WorldVector( const char *k, vec3_t v ) { const char *s = WorldKey( k ); VectorClear( v ); if ( !s[0] ) return qfalse; sscanf( s, "%f %f %f", &v[0], &v[1], &v[2] ); return qtrue; }
static void WorldLight( void ) {
	vec3_t v; float a; int k; const char *s;
	if ( WorldVector( "_color", v ) ) { a = atof( WorldKey( "ambient" ) ); VectorScale( v, a, ambientColor ); } if ( !ambientColor[0] && !ambientColor[1] && !ambientColor[2] ) WorldVector( "ambientlight", ambientColor );
	if ( !WorldVector( "sunlight", sunColor ) ) WorldVector( "suncolor", sunColor ); haveSun = sunColor[0] > 0 || sunColor[1] > 0 || sunColor[2] > 0; if ( !haveSun ) return;
	if ( WorldVector( "sundirection", v ) ) Forward( v, sunDirection ); else { VectorSet( v, 0.45, 0.3, 0.9 ); VectorNormalize( v, sunDirection ); }
	if ( !WorldVector( "sundiffusecolor", sunDiffuse ) ) VectorCopy( sunColor, sunDiffuse ); s = WorldKey( "sundiffuse" ); a = s[0] ? atof( s ) : 1; if ( noDiffuse || a <= 0 ) a = 0; haveDiffuse = a > 0;
	for ( k = 0 ; k < 3 ; k++ ) { sunDiffuse[k] = a * sunDiffuse[k] * DIFFUSE_SCALE; }
	{ int step = extra ? 1 : fast ? 4 : 2; skyFactor = step; for ( k = 0 ; k < 92 ; k += step ) if ( skyDirs[k][2] >= -0.3 ) skyList[numSky++] = k; }
}

/* ---- surfaces that give light ---- */
static void SubdivideAreaLight( winding_t *w, const vec3_t normal, const vec3_t color, float limit, qboolean twoSided ) {
	vec3_t mins, maxs, n; winding_t *f, *b; int k; area_t *a; float area; WindingBounds( w, mins, maxs );
	for ( k = 0 ; k < 3 ; k++ ) if ( maxs[k] - mins[k] > limit ) { VectorClear( n ); n[k] = 1; ClipWindingEpsilon( w, n, ( maxs[k] + mins[k] ) * 0.5, 0.1, &f, &b ); FreeWinding( w ); if ( f ) SubdivideAreaLight( f, normal, color, limit, twoSided ); if ( b ) SubdivideAreaLight( b, normal, color, limit, twoSided ); return; }
	area = WindingArea( w ); if ( area <= 0 || area > 20000000 ) return;
	areas = realloc( areas, ( numAreas + 1 ) * sizeof( *areas ) ); a = &areas[numAreas++]; a->w = w; WindingCenter( w, a->lamp ); a->dist = DotProduct( a->lamp, normal );
	/* It belongs to the leaf of a point exactly on the face. The front of a node's plane counts there, and all these planes point
	 * the positive way: a face that points the other way is filed under the solid leaf behind it and gives no light. Only with the
	 * legacy rules: else the lamp, just in front of the face, decides. */
	a->leaf = LeafAt( a->lamp ); VectorAdd( a->lamp, normal, a->lamp ); a->leafLamp = LeafAt( a->lamp ); if ( !legacy ) a->leaf = a->leafLamp; VectorCopy( normal, a->normal ); VectorCopy( color, a->color ); a->twoSided = twoSided;
}
static void ListLamp( int num, const vec3_t normal, const dlightdef_t *d ) {	/* for players and moving objects; as a spotlight with minus the mean distance of the corners */
	const dsurface_t *s = &drawSurfaces[num]; const drawVert_t *v = drawVerts + s->firstVert; elight_t *l; double r = 0; vec3_t c = { 0, 0, 0 }, e; float dist, area = 0; int i, k;
	for ( i = 0 ; i < s->numVerts ; i++ ) for ( k = 0 ; k < 3 ; k++ ) c[k] += v[i].xyz[k] + surfaceOrigin[num][k]; for ( k = 0 ; k < 3 ; k++ ) c[k] = c[k] * ( 1.0 / s->numVerts );
	for ( i = 0 ; i < s->numVerts ; i++ ) { double x = (double)v[i].xyz[0] + surfaceOrigin[num][0] - c[0], y = (double)v[i].xyz[1] + surfaceOrigin[num][1] - c[1], z = (double)v[i].xyz[2] + surfaceOrigin[num][2] - c[2]; r += sqrt( x*x + y*y + z*z ); } dist = r / s->numVerts; if ( dist <= 1 ) return;
	for ( i = 2 ; i < s->numVerts ; i++ ) { vec3_t a, b; VectorSubtract( v[i-1].xyz, v[0].xyz, a ); VectorSubtract( v[i].xyz, v[0].xyz, b ); CrossProduct( a, b, e ); area = area + 0.5 * sqrt( (double)e[0]*e[0] + (double)e[1]*e[1] + (double)e[2]*e[2] ); }
	lights = realloc( lights, ( numLights + 1 ) * sizeof( *lights ) ); l = &lights[numLights++]; memset( l, 0, sizeof( *l ) ); VectorAdd( c, normal, l->origin ); VectorCopy( normal, l->normal ); VectorCopy( d->lightColor, l->rawColor ); VectorCopy( d->lightColor, l->color );
	l->intensity = (float)( area / 7500 ) * d->lightIntensity * areaScale; l->photons = l->intensity * 7500; l->radiusByDist = -dist; l->spot = l->sphere = qtrue; l->leaf = LeafAt( l->origin );
}
static void CreateSurfaceLights( void ) {
	int i, j, k, side, n;
	for ( i = 0 ; i < numDrawSurfaces && i < numLightDefs ; i++ ) { const dsurface_t *s = &drawSurfaces[i]; const dlightdef_t *d = &dlightdefs[i]; winding_t **w; vec3_t c, normal; float limit; qboolean two;
		if ( !d->lightIntensity || s->numVerts < 3 || s->surfaceType == MST_FLARE || s->surfaceType == MST_BAD ) continue; two = d->twoSided != 0; n = FacetWindings( i, &w );
		if ( d->autosprite ) { elight_t *l; if ( s->numVerts != 4 ) continue; lights = realloc( lights, ( numLights + 1 ) * sizeof( *lights ) ); l = &lights[numLights++]; memset( l, 0, sizeof( *l ) ); for ( k = 0 ; k < 4 ; k++ ) VectorMA( l->origin, 0.25, drawVerts[s->firstVert + k].xyz, l->origin ); VectorCopy( d->lightColor, l->color ); l->photons = l->strength = d->lightIntensity * pointScale; l->lightmap = qtrue; l->leaf = LeafAt( l->origin ); continue; }
		if ( !n ) { w[0] = AllocWinding( s->numVerts ); w[0]->numpoints = s->numVerts; for ( k = 0 ; k < s->numVerts ; k++ ) VectorAdd( drawVerts[s->firstVert + k].xyz, surfaceOrigin[i], w[0]->p[k] ); }
		limit = d->lightSubdivide > 0 && d->lightSubdivide < 64 ? 96 : 64; VectorScale( d->lightColor, 3 * areaScale * d->lightIntensity, c );
		for ( side = 0 ; side <= two ; side++ ) for ( j = 0 ; j < n || ( !n && !j ) ; j++ ) { winding_t *q = side ? ReverseWinding( w[j] ) : CopyWinding( w[j] ); if ( n ) { vec_t dist; WindingPlane( w[j], normal, &dist ); } else VectorCopy( s->lightmapVecs[2], normal ); if ( side ) VectorSubtract( vec3_origin, normal, normal ); SubdivideAreaLight( q, normal, c, limit, two ); }
		if ( s->surfaceType == MST_PLANAR ) { ListLamp( i, s->lightmapVecs[2], d ); if ( two ) { VectorSubtract( vec3_origin, s->lightmapVecs[2], normal ); ListLamp( i, normal, d ); } }
	}
}
static int BySource( const void *a, const void *b ) { const source_t *x = a, *y = b; return x->leaf != y->leaf ? x->leaf - y->leaf : x->num < y->num ? -1 : x->num > y->num; }
static void SortSources( void ) {
	int i; sources = malloc( ( numLights + numAreas + 1 ) * sizeof( *sources ) );
	for ( i = 0 ; i < numLights ; i++ ) if ( lights[i].lightmap ) { sources[numSources].leaf = lights[i].leaf; sources[numSources++].num = i; } for ( i = 0 ; i < numAreas ; i++ ) { sources[numSources].leaf = areas[i].leaf; sources[numSources++].num = -i - 1; }
	qsort( sources, numSources, sizeof( *sources ), BySource );
}

/* ---- light at a point ---- */
static float PointToPolygonFormFactor( const vec3_t point, const vec3_t normal, const winding_t *w ) {
	vec3_t v, dirs[MAX_POINTS_ON_WINDING + 1]; int i; float total = 0, dot, angle, facing;
	for ( i = 0 ; i < w->numpoints ; i++ ) { VectorSubtract( w->p[i], point, dirs[i] ); VectorNormalize( dirs[i], dirs[i] ); } VectorCopy( dirs[0], dirs[i] );
	for ( i = 0 ; i < w->numpoints ; i++ ) { dot = DotProduct( dirs[i], dirs[i+1] ); if ( dot > 1 ) dot = 1; else if ( dot < -1 ) dot = -1; angle = acos( dot ); CrossProduct( dirs[i], dirs[i+1], v ); if ( VectorNormalize( v, v ) < 0.0001 ) continue; facing = DotProduct( normal, v ); total += facing * angle; if ( total > 6.3 || total < -6.3 ) return 0; }
	total *= 0.159154942919; return total;
}
static inline void FromLight( const elight_t *l, const vec3_t p, const vec3_t n, int leaf, vec3_t color ) {
	vec3_t dir, off, q; float dist, angle, add, cone = 1, f; if ( n && DotProduct( n, l->origin ) - DotProduct( n, p ) < 0 ) return; VectorSubtract( l->origin, p, dir );
	if ( l->spot ) { float along = -DotProduct( dir, l->normal ), r, at; if ( along < 0 ) return; VectorMA( l->origin, along, l->normal, q ); at = l->radiusByDist * along; VectorSubtract( p, q, off ); r = VectorLength( off ); if ( r >= at ) return; if ( r > at - 32 ) cone = ( at - r ) / 32.0; }
	{ float L = sqrt( (double)dir[0]*dir[0] + (double)dir[1]*dir[1] + (double)dir[2]*dir[2] ), o; dist = L; if ( L ) { o = 1.0 / L; dir[0] *= o; dir[1] *= o; dir[2] *= o; } } if ( l->spot && dist < 16 ) dist = 16; angle = n ? DotProduct( n, dir ) : 1;
	if ( l->linear ) { add = angle * l->photons * LINEAR_SCALE - dist / l->falloff; if ( add < 0 ) return; } else { float d = l->extra + dist, w = l->strength / ( d * d ); add = w * angle; }
	add *= cone; if ( !( add > 1 ) ) return; if ( !Clear( p, l->origin, leaf, l->leaf, &f ) || f <= 0 ) return;
	color[0] += add * l->color[0] * f; color[1] += add * l->color[1] * f; color[2] += add * l->color[2] * f;
}
static inline void FromArea( const area_t *a, const vec3_t p, const vec3_t normal, int leaf, vec3_t color ) {
	vec3_t q, n; float d, f, t; if ( normal ) { VectorCopy( normal, n ); if ( DotProduct( n, a->lamp ) - DotProduct( n, p ) < 0 ) return; } else { VectorSubtract( a->lamp, p, n ); VectorNormalize( n, n ); }
	d = DotProduct( p, a->normal ) - a->dist; if ( d < -1 && !a->twoSided ) return; if ( d > -8 && d < 8 ) { t = 8 - d; VectorMA( p, t, a->normal, q ); } else VectorCopy( p, q );
	f = PointToPolygonFormFactor( q, n, a->w ); if ( f <= 0 ) { if ( !a->twoSided ) return; f = -f; } if ( f * a->color[0] < 0.02 && f * a->color[1] < 0.02 && f * a->color[2] < 0.02 ) return;
	if ( !Clear( p, a->lamp, leaf, a->leafLamp, &t ) || t <= 0 ) return; color[0] += f * a->color[0] * t; color[1] += f * a->color[1] * t; color[2] += f * a->color[2] * t;
}
/* n NULL: for a point that is turned to all sides */
static void Direct( const vec3_t p, const vec3_t n, int leaf, vec3_t color ) {
	int i, c = dleafs[leaf].cluster, last = -1; qboolean sees = qfalse; float angle, f; VectorClear( color );
	for ( i = 0 ; i < numSources ; i++ ) { if ( sources[i].leaf != last ) { last = sources[i].leaf; sees = ClusterSees( c, dleafs[last].cluster ); } if ( !sees ) continue; if ( sources[i].num >= 0 ) FromLight( &lights[sources[i].num], p, n, leaf, color ); else FromArea( &areas[-sources[i].num - 1], p, n, leaf, color ); }
	if ( haveSun && SkyLeaf( leaf ) ) { angle = n ? DotProduct( n, sunDirection ) : 1; if ( angle > 0.0001 && SeesSky( p, sunDirection, leaf, &f ) && f > 0 ) { if ( !haveDiffuse ) angle *= 1.3f; for ( i = 0 ; i < 3 ; i++ ) color[i] += angle * sunColor[i] * f; } }
}
/* part and of: only every of-th direction of the sky, for of points that share them */
static void LightingFrom( const vec3_t p, const vec3_t n, int leaf, vec3_t color, int part, int of ) {
	int i; vec3_t from; Direct( p, n, leaf, color ); if ( !haveSun || !haveDiffuse || !SkyLeaf( leaf ) ) return; VectorAdd( p, n, from );
	for ( i = part ; i < numSky ; i += of ) { const float *d = skyDirs[skyList[i]]; float a = DotProduct( d, n ); if ( a <= 0 || !SeesSky( from, d, leaf, NULL ) ) continue; a = ( 1 - ( 1 - a ) / 2 ) * skyFactor * of; VectorMA( color, a, sunDiffuse, color ); }
}
void LightingAtSample( const vec3_t p, const vec3_t n, int leaf, vec3_t color ) { LightingFrom( p, n, leaf, color, 0, 1 ); }
void LightAround( const vec3_t p, int leaf, vec3_t color ) {
	int i; Direct( p, NULL, leaf, color ); if ( !haveSun || !haveDiffuse || !SkyLeaf( leaf ) ) return;
	for ( i = 0 ; i < numSky ; i++ ) if ( SeesSky( p, skyDirs[skyList[i]], leaf, NULL ) ) { VectorMA( color, 30, sunDiffuse, color ); return; }
}
/* Too bright: scaled so that the largest part is the limit. EA's build cuts off the first part as it is in the register, and
 * stores the other two as floats before: so a bright red often misses the limit by one, green and blue do not. */
void ColorToBytes( const vec3_t color, byte *out, float limit ) {
	float max = color[0]; int k; if ( color[1] > max ) max = color[1]; if ( color[2] > max ) max = color[2];
	if ( max > limit ) { double s = limit / (double)max; out[0] = (int)( color[0] * s ); out[1] = (int)(float)( color[1] * s ); out[2] = (int)(float)( color[2] * s ); return; }
	for ( k = 0 ; k < 3 ; k++ ) out[k] = (int)color[k];
}

/* ---- the work ---- */
static void LightOne( int i ) {
	sheet_t *h = &sheets[i]; int k, j, m; for ( k = 0 ; k < h->width * h->height ; k++ ) { const sample_t *o = &h->s[k]; if ( !o->state ) continue;
		if ( extra ) { vec3_t p[4], n[4], c, sum = { 0, 0, 0 }; m = ExtraPlaces( i, k, p, n ); if ( m ) { for ( j = 0 ; j < m ; j++ ) { if ( legacy ) LightingAtSample( p[j], n[j], o->leaf, c ); else LightingFrom( p[j], n[j], o->leaf, c, j, m );	/* the four points share the sky: a quarter of the rays */ VectorAdd( sum, c, sum ); } VectorScale( sum, 1.0 / m, h->color[k] ); continue; } }
		LightingAtSample( o->p, o->n, o->leaf, h->color[k] ); }
}
static byte **stored; static int overbright;
static void PageOf( int i, int *page, int *x, int *y ) { if ( i < numDrawSurfaces ) { *page = drawSurfaces[i].lightmapNum; *x = drawSurfaces[i].lightmapX; *y = drawSurfaces[i].lightmapY; } else { const dterraPatch_t *p = &dterrain[i - numDrawSurfaces]; *page = p->iLightMap; *x = p->s; *y = p->t; } }
/* hidden points get the mean of their neighbours */
static void Finish( int i ) {
	sheet_t *h = &sheets[i]; int w = h->width, x, y, a, b, k; float limit = overbright || ( i < numDrawSurfaces && dshaders[drawSurfaces[i].shaderNum].surfaceFlags & 0x1000 ) ? 255 : 127; if ( !h->s ) return; stored[i] = malloc( w * h->height * 3 );
	for ( y = 0 ; y < h->height ; y++ ) for ( x = 0 ; x < w ; x++ ) { vec3_t c = { 0, 0, 0 }, q; float weight = 0; k = y * w + x;
		if ( h->s[k].state ) { VectorAdd( h->color[k], ambientColor, c ); } else { for ( b = -1 ; b <= 1 ; b++ ) for ( a = -1 ; a <= 1 ; a++ ) { float d = a && b ? 0.75 : 1; int o = ( y + b ) * w + x + a; if ( x + a < 0 || x + a >= w || y + b < 0 || y + b >= h->height || !h->s[o].state ) continue; VectorAdd( h->color[o], ambientColor, q ); VectorMA( c, d, q, c ); weight += d; } if ( weight ) { VectorScale( c, 1.0 / weight, c ); } }
		ColorToBytes( c, stored[i] + 3 * k, limit ); }
}
/* The first and last row also go into the free rows above and below. The columns beside a face should get its edge, but EA's
 * tool takes the pixel below (left side) or above (right side) instead of the one beside. So what is there depends on the
 * faces stored before: this must run in the order of the faces. */
static void Store( int i ) {
	const sheet_t *h = &sheets[i]; int page, x0, y0, y, w = h->width, n = h->height; byte *p; if ( !stored[i] ) return; PageOf( i, &page, &x0, &y0 ); p = lightBytes + ( page * LIGHTMAP_WIDTH * LIGHTMAP_HEIGHT + x0 ) * 3;
#define ROW( y ) ( p + ( y ) * LIGHTMAP_WIDTH * 3 )
	for ( y = 0 ; y < n ; y++ ) memcpy( ROW( y0 + y ), stored[i] + y * w * 3, w * 3 ); if ( i >= numDrawSurfaces ) return;
	if ( y0 > 0 ) memcpy( ROW( y0 - 1 ), ROW( y0 ), w * 3 ); if ( y0 + n < LIGHTMAP_HEIGHT ) memcpy( ROW( y0 + n ), ROW( y0 + n - 1 ), w * 3 );
	for ( y = y0 > 0 ? y0 - 1 : 0 ; y <= y0 + n && y < LIGHTMAP_HEIGHT ; y++ ) {
		if ( x0 > 0 && y + 1 < LIGHTMAP_HEIGHT ) memcpy( ROW( y ) - 3, ROW( y + 1 ) - 3, 3 ); if ( x0 + w < LIGHTMAP_WIDTH && y > 0 ) memcpy( ROW( y ) + w * 3, ROW( y - 1 ) + w * 3, 3 );
	}
}
int LightMain( int argc, char **argv ) {
	char bsp[1024]; int i, j, n; double start = I_FloatTime(), t;
#define SWITCH( name, var ) else if ( !strcmp( argv[i], name ) ) var = qtrue;
#define VALUE( name, to ) else if ( !strcmp( argv[i], name ) && i + 1 < argc ) { float v = atof( argv[++i] ); to; }
	for ( i = 1 ; i < argc && argv[i][0] == '-' ; i++ ) {
		if ( !strcmp( argv[i], "-final" ) ) { extra = extraGrid = qtrue; bounces = 32; fast = notrace = noSurfShadows = noCurveShadows = noPatchShadows = qfalse; }
		SWITCH( "-fast", fast ) SWITCH( "-extra", extra ) SWITCH( "-extragrid", extraGrid ) SWITCH( "-notrace", notrace ) SWITCH( "-nodiffusesun", noDiffuse ) SWITCH( "-nogrid", noGrid ) SWITCH( "-fullsky", fullSky ) SWITCH( "-nosurfshadows", noSurfShadows ) SWITCH( "-nocurveshadows", noCurveShadows ) SWITCH( "-nopatchshadows", noPatchShadows )
		VALUE( "-bounce", bounces = v < 0 ? 0 : v > 32 ? 32 : v ) VALUE( "-radscale", radScale = v < 0 ? 0 : v > 2 ? 2 : v ) VALUE( "-attenuate", attenuation = ( v < 0 ? 0 : v > 100 ? 100 : v ) / 100 ) VALUE( "-chop", chop = v < 2 ? 2 : v ) VALUE( "-minchop", minChop = v < 1 ? 1 : v ) VALUE( "-point", pointScale *= v ) VALUE( "-area", areaScale *= v )
		else Error( "Unknown option \"%s\"", argv[i] );
	}
	if ( i != argc - 1 ) Error( "usage: mohmap -light [-fast | -extra | -final] [-bounce n] [-nodiffusesun] [-nogrid] [-extragrid] [-threads n] map" ); if ( extra ) fast = qfalse;
	strcpy( bsp, ExpandArg( argv[i] ) ); StripExtension( bsp ); strcat( bsp, ".bsp" ); LoadBSPFile( bsp ); ParseEntities(); LoadShaderInfo(); if ( !nummodels || !numnodes ) Error( "%s has no world", bsp );
	surfaceOrigin = calloc( numDrawSurfaces + 1, sizeof( vec3_t ) );
	for ( i = 1 ; i < num_entities ; i++ ) { const char *m = ValueForKey( &entities[i], "model" ); vec3_t o; if ( m[0] != '*' || ( j = atoi( m + 1 ) ) <= 0 || j >= nummodels ) continue; GetVectorForKey( &entities[i], "origin", o ); for ( n = 0 ; n < dmodels[j].numSurfaces ; n++ ) VectorCopy( o, surfaceOrigin[dmodels[j].firstSurface + n] ); }
	overbright = !Q_strncasecmp( ValueForKey( &entities[0], "overbright" ), "entities", 8 ); LoadWorld( bsp ); WorldLight(); CreateEntityLights(); CreateSurfaceLights(); SortSources(); TerrainNormals(); _printf( "%5i lights\n%5i light emitting pieces\n", numLights, numAreas );
	n = numSheets = numDrawSurfaces + numTerraPatches; sheets = calloc( n + 1, sizeof( *sheets ) ); for ( i = 0 ; i < n ; i++ ) PrepareSamples( i );
	t = I_FloatTime(); RunThreadsOnIndividual( n, qfalse, PlaceSamples ); _printf( "%5.1f seconds: light points\n", I_FloatTime() - t );
	t = I_FloatTime(); RunThreadsOnIndividual( n, qfalse, LightOne ); _printf( "%5.1f seconds: direct light\n", I_FloatTime() - t );
	if ( !legacy ) { t = I_FloatTime(); EvenWalls(); _printf( "%5.1f seconds: even walls\n", I_FloatTime() - t ); }
	if ( bounces > 0 && HaveVis() ) { t = I_FloatTime(); Radiosity(); _printf( "%5.1f seconds: bounced light\n", I_FloatTime() - t ); }
	for ( j = -1, i = 0 ; i < n ; i++ ) if ( sheets[i].s ) { int page, x, y; PageOf( i, &page, &x, &y ); if ( page > j ) j = page; }
	numLightBytes = ( j + 1 ) * LIGHTMAP_WIDTH * LIGHTMAP_HEIGHT * 3; memset( lightBytes, 0, numLightBytes ); stored = calloc( n + 1, sizeof( *stored ) ); RunThreadsOnIndividual( n, qfalse, Finish ); for ( i = 0 ; i < n ; i++ ) Store( i );
	t = I_FloatTime(); if ( bounces > 0 && HaveVis() ) BouncedForModels(); LightModels(); _printf( "%5.1f seconds: static models\n", I_FloatTime() - t ); EntityLights(); if ( !noGrid ) { t = I_FloatTime(); LightGrid(); _printf( "%5.1f seconds: light grid\n", I_FloatTime() - t ); }
	WriteBSPFile( bsp ); _printf( "%5.1f seconds elapsed\n", I_FloatTime() - start ); return 0;
}
