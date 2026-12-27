/* light.h -- the light stage. GPL-2.0-or-later; see light.c for where the rules come from. */
#ifndef LIGHT_H
#define LIGHT_H
#include "cmdlib.h"
#include "mathlib.h"
#include "mohaa_bsp.h"
#include "bspfile.h"
#include "gamefs.h"
#include "threads.h"
#include "shaders.h"
#include "polylib.h"
#include "scriplib.h"
#include "mesh.h"
#ifndef VectorSet
#define VectorSet( v, a, b, c ) ( (v)[0] = (a), (v)[1] = (b), (v)[2] = (c) )
#endif

typedef struct {
	vec3_t		origin, color, rawColor, normal;	/* color: brightest part 1; normal: where a spotlight points */
	float		intensity, photons, radiusByDist, falloff;
	float		strength, extra;					/* light = strength * cos / (extra + distance)^2 */
	qboolean	linear, spot, lightmap, sphere, needsTrace;
	int			leaf;
} elight_t;

extern qboolean		fast, extra, notrace, extraGrid, haveSun, haveDiffuse; extern vec3_t ambientColor;
extern int			bounces; extern float radScale, attenuation, chop, minChop;

/* one point that wants light. state 0: hidden */
typedef struct { vec3_t p, n; int state, leaf; } sample_t;
/* the light points of a surface: numDrawSurfaces surfaces, then the terrain patches */
typedef struct { int width, height; sample_t *s; vec3_t *color, *mesh, *meshNormal; } sheet_t;	/* mesh: of curves and terrain, the points on the surface */
extern sheet_t *sheets; extern int numSheets;

/* world.c */
void	LoadWorld( const char *bsp );
int		LeafAt( const vec3_t p );
qboolean ClusterSees( int cluster, int to );
qboolean HaveVis( void );
qboolean SkyLeaf( int leaf );
qboolean PointInSolid( const vec3_t p );
qboolean Clear( const vec3_t from, const vec3_t to, int leaf, int leafTo, float *light );
qboolean SeesSky( const vec3_t from, const vec3_t dir, int leaf, float *light );
float	HitFraction( const vec3_t from, const vec3_t to );
int		FacetWindings( int surface, winding_t ***out );
void	TerrainThere( const dterraPatch_t *p, byte there[8][8][2] );
void	CellTriangle( int x, int y, int tri, int out[3][2] );
/* light.c */
void	LightingAtSample( const vec3_t origin, const vec3_t normal, int leaf, vec3_t color );	/* without the ambient light */
void	LightAround( const vec3_t origin, int leaf, vec3_t color );								/* for a point that is turned to all sides */
void	ColorToBytes( const vec3_t color, byte *out, float limit );
extern vec3_t *surfaceOrigin; extern elight_t *lights; extern int numLights;
/* samples.c */
int		FaceCorners( int surface, vec3_t *out );		/* without the middle of a fan, double corners and those on a straight line */
void	PrepareSamples( int i );						/* one after the other: id's mesh code has global tables */
void	PlaceSamples( int i );
void	TerrainNormals( void ); extern vec3_t (*terrainNormal)[9][9];
int		ExtraPlaces( int i, int k, vec3_t p[4], vec3_t n[4] );	/* -extra: up to four places around a light point */
/* wall.c */
void	EvenWalls( void );								/* the pieces of a wall share their light points */
/* image.c */
void	MeanColor( const shaderInfo_t *si, vec3_t color );
float	ReflectOf( const shaderInfo_t *si );
const byte *AlphaOf( const shaderInfo_t *si, int *w, int *h );
/* models.c, grid.c, bounce.c */
void	LightModels( void );
void	EntityLights( void );
void	LightGrid( void );
void	Radiosity( void );
void	BouncedForModels( void );
void	BouncedVertex( const vec3_t p, const vec3_t n, int leaf, vec3_t out );
#endif
