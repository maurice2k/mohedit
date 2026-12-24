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
/*
 * mohaa_bsp.h -- the .bsp file of Medal of Honor: Allied Assault (ident "2015", version 19) and the global arrays
 * every stage works on. Derived from id's qfiles.h/bspfile.h; MOHAA's records were measured on compiled maps.
 * Little-endian machines only.
 */
#ifndef __MOHAA_BSP__
#define __MOHAA_BSP__
#include "cmdlib.h"
#include "mathlib.h"

#define	MAX_QPATH	64
#define BSP_IDENT	(('5'<<24)+('1'<<16)+('0'<<8)+'2')
#define BSP_VERSION	19

enum {
	LUMP_SHADERS, LUMP_PLANES, LUMP_LIGHTMAPS, LUMP_SURFACES, LUMP_DRAWVERTS, LUMP_DRAWINDEXES, LUMP_LEAFBRUSHES,
	LUMP_LEAFSURFACES, LUMP_LEAFS, LUMP_NODES, LUMP_SIDEEQUATIONS, LUMP_BRUSHSIDES, LUMP_BRUSHES, LUMP_MODELS,
	LUMP_ENTITIES, LUMP_VISIBILITY, LUMP_LIGHTGRIDPALETTE, LUMP_LIGHTGRIDOFFSETS, LUMP_LIGHTGRIDDATA,
	LUMP_SPHERELIGHTS, LUMP_SPHERELIGHTVIS, LUMP_LIGHTDEFS, LUMP_TERRAIN, LUMP_TERRAININDEXES,
	LUMP_STATICMODELDATA, LUMP_STATICMODELDEF, LUMP_STATICMODELINDEXES, LUMP_DUMMY, HEADER_LUMPS
};
typedef struct { int fileofs, filelen; } lump_t;
typedef struct { int ident, version, checksum; lump_t lumps[HEADER_LUMPS]; } dheader_t;

typedef struct { char shader[MAX_QPATH]; int surfaceFlags, contentFlags, subdivisions; char fenceMaskImage[MAX_QPATH]; } dshader_t;	/* 140 */
typedef struct { float normal[3], dist; } dplane_t;													/* 16 */
typedef enum { MST_BAD, MST_PLANAR, MST_PATCH, MST_TRIANGLE_SOUP, MST_FLARE, MST_TERRAIN } mapSurfaceType_t;
typedef struct {
	int shaderNum, fogNum, surfaceType, firstVert, numVerts, firstIndex, numIndexes;
	int lightmapNum, lightmapX, lightmapY, lightmapWidth, lightmapHeight;
	float lightmapOrigin[3], lightmapVecs[3][3];	/* for patches, [0] and [1] are lodbounds */
	int patchWidth, patchHeight;
	float subdivisions;
} dsurface_t;																						/* 108 */
typedef struct { vec3_t xyz; float st[2], lightmap[2]; vec3_t normal; byte color[4]; } drawVert_t;	/* 44 */
typedef struct {
	int cluster, area, mins[3], maxs[3];
	int firstLeafSurface, numLeafSurfaces, firstLeafBrush, numLeafBrushes;
	int firstTerraPatch, numTerraPatches, firstStaticModel, numStaticModels;
} dleaf_t;																							/* 64 */
typedef struct { int planeNum, children[2], mins[3], maxs[3]; } dnode_t;								/* 36, negative child: -(leaf+1) */
typedef struct { float s[4], t[4]; } dsideEquation_t;													/* 32, number 0 means none */
typedef struct { int planeNum, shaderNum, equationNum; } dbrushside_t;									/* 12 */
typedef struct { int firstSide, numSides, shaderNum; } dbrush_t;										/* 12 */
typedef struct { float mins[3], maxs[3]; int firstSurface, numSurfaces, firstBrush, numBrushes; } dmodel_t;	/* 40 */
typedef struct {
	float origin[3], color[3], intensity; int leaf, needs_trace, spot_light; float spot_dir[3], spot_radiusbydistance;
} dspherel_t;																						/* 56 */
typedef struct {
	int lightIntensity, lightAngle, lightmapResolution, twoSided, lightLinear; float lightColor[3];
	float lightFalloff, backsplashFraction, backsplashDistance, lightSubdivide; int autosprite;
} dlightdef_t;																						/* 52 */
typedef struct {
	byte flags, lmapScale, s, t; float texCoord[2][2][2]; signed char x, y; short iBaseHeight;
	unsigned short iShader, iLightMap; short iNorth, iEast, iSouth, iWest;
	unsigned short vertFlags[2][63]; byte heightmap[9*9], pad[3];
} dterraPatch_t;																						/* 388 */
typedef struct {
	char model[128]; float origin[3], angles[3], scale; int firstVertexData; short numVertexData, pad;
} dstaticModel_t;																						/* 164 */

#define LIGHTMAP_WIDTH		128
#define LIGHTMAP_HEIGHT		128

#define	MAX_MAP_MODELS		0x1000
#define	MAX_MAP_BRUSHES		0x10000
#define	MAX_MAP_ENTITIES	0x4000
#define	MAX_MAP_ENTSTRING	0x200000
#define	MAX_MAP_SHADERS		0x1000
#define	MAX_MAP_AREAS		0x100
#define	MAX_MAP_PLANES		0x40000
#define	MAX_MAP_NODES		0x40000
#define	MAX_MAP_BRUSHSIDES	0x80000
#define	MAX_MAP_EQUATIONS	0x10000
#define	MAX_MAP_LEAFS		0x40000
#define	MAX_MAP_LEAFFACES	0x100000
#define	MAX_MAP_LEAFBRUSHES 0x100000
#define	MAX_MAP_PORTALS		0x40000
#define	MAX_MAP_LIGHTING	0x4000000
#define	MAX_MAP_LIGHTGRID	0x4000000
#define	MAX_MAP_VISIBILITY	0x4000000
#define	MAX_MAP_DRAW_SURFS	0x20000
#define	MAX_MAP_DRAW_VERTS	0x100000
#define	MAX_MAP_DRAW_INDEXES 0x200000
#define	MAX_MAP_TERRAIN		0x4000
#define	MAX_MAP_STATICS		0x8000
#define	MAX_KEY				32
#define	MAX_VALUE			1024
#define	MAX_WORLD_COORD		( 16384 )
#define	MIN_WORLD_COORD		( -16384 )
#define WORLD_SIZE			( MAX_WORLD_COORD - MIN_WORLD_COORD )

/* surfaceparms (values as in the compiled maps) */
#define	CONTENTS_SOLID			1
#define	CONTENTS_LAVA			8
#define	CONTENTS_SLIME			0x10
#define	CONTENTS_WATER			0x20
#define	CONTENTS_FOG			0x40
#define	CONTENTS_FENCE			0x2000
#define	CONTENTS_AREAPORTAL		0x8000
#define	CONTENTS_PLAYERCLIP		0x10000
#define	CONTENTS_MONSTERCLIP	0x20000
#define	CONTENTS_WEAPONCLIP		0x40000
#define	CONTENTS_VEHICLECLIP	0x80000
#define	CONTENTS_SHOOTONLY		0x100000
#define	CONTENTS_ORIGIN			0x1000000
#define	CONTENTS_DETAIL			0x8000000
#define	CONTENTS_STRUCTURAL		0x10000000
#define	CONTENTS_TRANSLUCENT	0x20000000
#define	CONTENTS_NODROP			0x80000000

#define	SURF_NODAMAGE			0x1
#define	SURF_SLICK				0x2
#define	SURF_SKY				0x4
#define	SURF_LADDER				0x8
#define	SURF_NOIMPACT			0x10
#define	SURF_NOMARKS			0x20
#define	SURF_CASTSHADOW			0x40
#define	SURF_NODRAW				0x80
#define	SURF_NOLIGHTMAP			0x100
#define	SURF_ALPHASHADOW		0x200
#define	SURF_NOSTEPS			0x400
#define	SURF_NONSOLID			0x800
#define	SURF_PAPER				0x2000
#define	SURF_WOOD				0x4000
#define	SURF_METAL				0x8000
#define	SURF_ROCK				0x10000
#define	SURF_DIRT				0x20000
#define	SURF_GRILL				0x40000
#define	SURF_GRASS				0x80000
#define	SURF_MUD				0x100000
#define	SURF_PUDDLE				0x200000
#define	SURF_GLASS				0x400000
#define	SURF_GRAVEL				0x800000
#define	SURF_SAND				0x1000000
#define	SURF_FOLIAGE			0x2000000
#define	SURF_SNOW				0x4000000
#define	SURF_CARPET				0x8000000
#define	SURF_BACKSIDE			0x10000000
#define	SURF_NODLIGHT			0x20000000
#define	SURF_HINT				0x40000000
#define	SURF_TYPES				0xfffe000

/* ---- the loaded file ---- */
#ifdef __EMSCRIPTEN__	/* only pointers there, see bspfile.c */
#define LUMP_ARRAY(T,name,num,max)	extern int num; extern T *name;
#else
#define LUMP_ARRAY(T,name,num,max)	extern int num; extern T name[max];
#endif
LUMP_ARRAY( dshader_t,		dshaders,		numShaders,			MAX_MAP_SHADERS )
LUMP_ARRAY( dplane_t,		dplanes,		numplanes,			MAX_MAP_PLANES )
LUMP_ARRAY( byte,			lightBytes,		numLightBytes,		MAX_MAP_LIGHTING )
LUMP_ARRAY( dsurface_t,		drawSurfaces,	numDrawSurfaces,	MAX_MAP_DRAW_SURFS )
LUMP_ARRAY( drawVert_t,		drawVerts,		numDrawVerts,		MAX_MAP_DRAW_VERTS )
LUMP_ARRAY( int,			drawIndexes,	numDrawIndexes,		MAX_MAP_DRAW_INDEXES )
LUMP_ARRAY( int,			dleafbrushes,	numleafbrushes,		MAX_MAP_LEAFBRUSHES )
LUMP_ARRAY( int,			dleafsurfaces,	numleafsurfaces,	MAX_MAP_LEAFFACES )
LUMP_ARRAY( dleaf_t,		dleafs,			numleafs,			MAX_MAP_LEAFS )
LUMP_ARRAY( dnode_t,		dnodes,			numnodes,			MAX_MAP_NODES )
LUMP_ARRAY( dsideEquation_t, dsideequations, numSideEquations,	MAX_MAP_EQUATIONS )
LUMP_ARRAY( dbrushside_t,	dbrushsides,	numbrushsides,		MAX_MAP_BRUSHSIDES )
LUMP_ARRAY( dbrush_t,		dbrushes,		numbrushes,			MAX_MAP_BRUSHES )
LUMP_ARRAY( dmodel_t,		dmodels,		nummodels,			MAX_MAP_MODELS )
LUMP_ARRAY( char,			dentdata,		entdatasize,		MAX_MAP_ENTSTRING )
LUMP_ARRAY( byte,			visBytes,		numVisBytes,		MAX_MAP_VISIBILITY )
LUMP_ARRAY( byte,			gridPalette,	numGridPalette,		768 )
LUMP_ARRAY( unsigned short,	gridOffsets,	numGridOffsets,		MAX_MAP_LIGHTGRID/2 )
LUMP_ARRAY( byte,			gridData,		numGridData,		MAX_MAP_LIGHTGRID )
LUMP_ARRAY( dspherel_t,		dspherelights,	numSphereLights,	MAX_MAP_ENTITIES )
LUMP_ARRAY( int,			dspherelightvis, numSphereLightVis,	MAX_MAP_LEAFFACES )
LUMP_ARRAY( dlightdef_t,	dlightdefs,		numLightDefs,		MAX_MAP_DRAW_SURFS )
LUMP_ARRAY( dterraPatch_t,	dterrain,		numTerraPatches,	MAX_MAP_TERRAIN )
LUMP_ARRAY( unsigned short,	dterraindexes,	numTerraIndexes,	MAX_MAP_LEAFFACES )
LUMP_ARRAY( byte,			dstaticdata,	numStaticData,		MAX_MAP_LIGHTING )
LUMP_ARRAY( dstaticModel_t,	dstatics,		numStaticModels,	MAX_MAP_STATICS )
LUMP_ARRAY( unsigned short,	dstaticindexes,	numStaticIndexes,	MAX_MAP_LEAFFACES )
extern int bspChecksum;				/* as read; written as is */
extern int numTailBytes; extern byte bspTail[1024];	/* what follows the last lump in EA's files (counters) */

void	LoadBSPFile( const char *filename );
void	WriteBSPFile( const char *filename );
unsigned HeaderChecksum( const dheader_t *head );
void	PrintBSPFileSizes( void );

/* ---- entities ---- */
typedef struct epair_s { struct epair_s *next; char *key; char *value; } epair_t;
typedef struct {
	vec3_t		origin;
	struct bspbrush_s	*brushes;
	struct parseMesh_s	*patches;
	int			firstDrawSurf;
	epair_t		*epairs;
	int			mapEntityNum;		/* number in the .map file */
} entity_t;
extern	int			num_entities;
extern	entity_t	entities[MAX_MAP_ENTITIES];
void	ParseEntities( void );
void	UnparseEntities( void );
void 	SetKeyValue( entity_t *ent, const char *key, const char *value );
const char 	*ValueForKey( const entity_t *ent, const char *key );	/* "" if not present */
vec_t	FloatForKey( const entity_t *ent, const char *key );
void 	GetVectorForKey( const entity_t *ent, const char *key, vec3_t vec );
epair_t *ParseEpair( void );
void	PrintEntity( const entity_t *ent );
#endif
