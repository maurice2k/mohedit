/* surf.h -- the surface stage. GPL-2.0-or-later. */
#ifndef SURF_H
#define SURF_H
#include "surfstage.h"
/* what id's mapDrawSurface_t has no room for, by the same number */
typedef struct { int surfaceFlags, contents; float subdivisions, density; int emitted; side_t **parts; int numParts; } surfExtra_t;
extern surfExtra_t surfExtra[MAX_MAP_DRAW_SURFS];
#define EXTRA( ds )		( &surfExtra[ (ds) - mapDrawSurfs ] )
#define SurfFlags( ds )	( EXTRA( ds )->surfaceFlags )
#define SurfDensity( ds ) ( (int)( EXTRA( ds )->density > 0 ? EXTRA( ds )->density : mapDensity ) )
extern float mapDensity;
extern int numLightmaps;
vec_t	IdNormalize( const vec3_t in, vec3_t out );
int		SurfShader( mapDrawSurface_t *ds );
void	SurfEmitted( mapDrawSurface_t *ds, int number );
void	AllocLightmap( int w, int h, int *x, int *y );
winding_t *WindingFromDrawSurf( mapDrawSurface_t *ds );
void	MergeDrawSurfs( entity_t *e );
extern int mergeCleanFirst;
void	TerrainIntoLeafs( tree_t *tree, int what );
void	ShaderColor( const shaderInfo_t *si, vec3_t color );
void	EmitStatics( tree_t *tree );
#endif
