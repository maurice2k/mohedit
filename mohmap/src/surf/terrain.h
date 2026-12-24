/* terrain.h -- see terrain.c. GPL-2.0-or-later. */
#ifndef TERRAIN_H
#define TERRAIN_H
typedef struct { int hole, flag2; char shader[MAX_QPATH]; float shift[2], rotate, size, scale[2]; int contents, surfaceFlags, value; shaderInfo_t *si; faceWords_t words; } terrainCell_t;
typedef struct mapTerrain_s { struct mapTerrain_s *next; int width, height, flags; vec3_t origin; terrainCell_t *cells; float *heights; byte (*marks)[2]; } mapTerrain_t;
typedef struct { mapTerrain_t *t; int col, row; } terrainPlace_t;	/* where a patch is in its grid */
extern terrainPlace_t terrainPlace[MAX_MAP_TERRAIN];
extern mapTerrain_t *mapTerrain; extern int numMapTerrain;
#define VectorSet3(v,a,b,c) ( (v)[0] = (a), (v)[1] = (b), (v)[2] = (c) )
void ParseTerrain( void );
int MakeTerrainPatches( dterraPatch_t *out, terrainCell_t **cells, vec3_t *mins, vec3_t *maxs );
void TerrainTexCoord( const terrainCell_t *q, int x, int y, float out[2] );
#define MARK_HIDDEN		1
#endif
