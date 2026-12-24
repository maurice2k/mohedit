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
/* bspfile.c -- reading and writing MOHAA's .bsp and its entity text. Based on id's bspfile.c. */
#include "bspfile.h"
#include "scriplib.h"
#include <stddef.h>

#undef LUMP_ARRAY
#ifdef __EMSCRIPTEN__
#define DEF(T,name,num,max)	int num; T *name; typedef T name##_whole[max];
#else
#define DEF(T,name,num,max)	int num; T name[max];
#endif
DEF( dshader_t, dshaders, numShaders, MAX_MAP_SHADERS )
DEF( dplane_t, dplanes, numplanes, MAX_MAP_PLANES )
DEF( byte, lightBytes, numLightBytes, MAX_MAP_LIGHTING )
DEF( dsurface_t, drawSurfaces, numDrawSurfaces, MAX_MAP_DRAW_SURFS )
DEF( drawVert_t, drawVerts, numDrawVerts, MAX_MAP_DRAW_VERTS )
DEF( int, drawIndexes, numDrawIndexes, MAX_MAP_DRAW_INDEXES )
DEF( int, dleafbrushes, numleafbrushes, MAX_MAP_LEAFBRUSHES )
DEF( int, dleafsurfaces, numleafsurfaces, MAX_MAP_LEAFFACES )
DEF( dleaf_t, dleafs, numleafs, MAX_MAP_LEAFS )
DEF( dnode_t, dnodes, numnodes, MAX_MAP_NODES )
DEF( dsideEquation_t, dsideequations, numSideEquations, MAX_MAP_EQUATIONS )
DEF( dbrushside_t, dbrushsides, numbrushsides, MAX_MAP_BRUSHSIDES )
DEF( dbrush_t, dbrushes, numbrushes, MAX_MAP_BRUSHES )
DEF( dmodel_t, dmodels, nummodels, MAX_MAP_MODELS )
DEF( char, dentdata, entdatasize, MAX_MAP_ENTSTRING )
DEF( byte, visBytes, numVisBytes, MAX_MAP_VISIBILITY )
DEF( byte, gridPalette, numGridPalette, 768 )
DEF( unsigned short, gridOffsets, numGridOffsets, MAX_MAP_LIGHTGRID/2 )
DEF( byte, gridData, numGridData, MAX_MAP_LIGHTGRID )
DEF( dspherel_t, dspherelights, numSphereLights, MAX_MAP_ENTITIES )
DEF( int, dspherelightvis, numSphereLightVis, MAX_MAP_LEAFFACES )
DEF( dlightdef_t, dlightdefs, numLightDefs, MAX_MAP_DRAW_SURFS )
DEF( dterraPatch_t, dterrain, numTerraPatches, MAX_MAP_TERRAIN )
DEF( unsigned short, dterraindexes, numTerraIndexes, MAX_MAP_LEAFFACES )
DEF( byte, dstaticdata, numStaticData, MAX_MAP_LIGHTING )
DEF( dstaticModel_t, dstatics, numStaticModels, MAX_MAP_STATICS )
DEF( unsigned short, dstaticindexes, numStaticIndexes, MAX_MAP_LEAFFACES )
int bspChecksum; int numTailBytes; byte bspTail[1024];

typedef struct { const char *name; void *data; int *num; int size, max; } lumpDef_t;
#ifdef __EMSCRIPTEN__
#define L(name,num) { #name, &name, &num, sizeof(name[0]), sizeof(name##_whole) }
#else
#define L(name,num) { #name, name, &num, sizeof(name[0]), sizeof(name) }
#endif
static lumpDef_t lumpDefs[LUMP_DUMMY] = {
	L( dshaders, numShaders ), L( dplanes, numplanes ), L( lightBytes, numLightBytes ), L( drawSurfaces, numDrawSurfaces ),
	L( drawVerts, numDrawVerts ), L( drawIndexes, numDrawIndexes ), L( dleafbrushes, numleafbrushes ),
	L( dleafsurfaces, numleafsurfaces ), L( dleafs, numleafs ), L( dnodes, numnodes ), L( dsideequations, numSideEquations ),
	L( dbrushsides, numbrushsides ), L( dbrushes, numbrushes ), L( dmodels, nummodels ), L( dentdata, entdatasize ),
	L( visBytes, numVisBytes ), L( gridPalette, numGridPalette ), L( gridOffsets, numGridOffsets ), L( gridData, numGridData ),
	L( dspherelights, numSphereLights ), L( dspherelightvis, numSphereLightVis ), L( dlightdefs, numLightDefs ),
	L( dterrain, numTerraPatches ), L( dterraindexes, numTerraIndexes ), L( dstaticdata, numStaticData ),
	L( dstatics, numStaticModels ), L( dstaticindexes, numStaticIndexes ),
};
#ifdef __EMSCRIPTEN__
/* These tables are 490 MB, mostly never used. As arrays they would be filled with zeros at every start of the WebAssembly
 * program, and so really be taken. New memory is zero already and is only taken where it is used. */
#include <unistd.h>
__attribute__((constructor)) static void MakeTables( void ) {
	int i; for ( i = 0 ; i < LUMP_DUMMY ; i++ ) { void *p = sbrk( ( lumpDefs[i].max + 15 ) & ~15 ); if ( p == (void *)-1 ) Error( "No memory for %s", lumpDefs[i].name ); *(void **)lumpDefs[i].data = p; lumpDefs[i].data = p; }
}
#endif

typedef char sizeCheck[ sizeof(dshader_t)==140 && sizeof(dsurface_t)==108 && sizeof(drawVert_t)==44 && sizeof(dleaf_t)==64 && sizeof(dnode_t)==36
	&& sizeof(dmodel_t)==40 && sizeof(dspherel_t)==56 && sizeof(dlightdef_t)==52 && sizeof(dterraPatch_t)==388 && sizeof(dstaticModel_t)==164 ? 1 : -1 ];

void LoadBSPFile( const char *filename ) {
	byte *b; int i, len = LoadFile( filename, (void **)&b ), end = sizeof(dheader_t); dheader_t *h = (dheader_t *)b;
	if ( len < (int)sizeof(dheader_t) || h->ident != BSP_IDENT ) Error( "%s is not a MOHAA bsp file", filename );
	if ( h->version != BSP_VERSION ) Error( "%s is version %i, not %i", filename, h->version, BSP_VERSION );
	bspChecksum = h->checksum;
	for ( i = 0 ; i < LUMP_DUMMY ; i++ ) {
		lumpDef_t *d = &lumpDefs[i]; int o = h->lumps[i].fileofs, l = h->lumps[i].filelen;
		if ( o < 0 || l < 0 || o > len || l > len - o ) Error( "LoadBSPFile: lump %s is outside the file", d->name );
		if ( l % d->size ) Error( "LoadBSPFile: odd lump size (%s)", d->name );
		if ( l > d->max ) Error( "LoadBSPFile: too many %s", d->name );
		memcpy( d->data, b + o, l ); *d->num = l / d->size; if ( l && ( ( o + l + 3 ) & ~3 ) > end ) end = ( o + l + 3 ) & ~3;
	}
	numTailBytes = 0; if ( end < len && len - end <= (int)sizeof(bspTail) ) { numTailBytes = len - end; memcpy( bspTail, b + end, numTailBytes ); }
	free( b );
}

/* MD4 (RFC 1320) of the header with a checksum of 0; the four words of the digest xored. It depends on nothing but the
 * places and lengths of the sections. */
unsigned HeaderChecksum( const dheader_t *head ) {
	byte b[256]; unsigned x[16], s[4] = { 0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476 }, o[4], f, t; int block, i, r, k; dheader_t h = *head;
	static const int shift[3][4] = { { 3, 7, 11, 19 }, { 3, 5, 9, 13 }, { 3, 9, 11, 15 } }; static const int third[16] = { 0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15 };
	h.checksum = 0; memset( b, 0, sizeof(b) ); memcpy( b, &h, sizeof(h) ); b[sizeof(h)] = 0x80; i = sizeof(h) * 8; memcpy( b + sizeof(b) - 8, &i, 4 );
	for ( block = 0 ; block < (int)sizeof(b) ; block += 64 ) {
		memcpy( x, b + block, 64 ); memcpy( o, s, sizeof(o) );
		for ( r = 0 ; r < 3 ; r++ ) for ( i = 0 ; i < 16 ; i++ ) {
			k = r == 0 ? i : r == 1 ? ( i & 3 ) * 4 + ( i >> 2 ) : third[i];
			f = r == 0 ? ( ( s[1] & s[2] ) | ( ~s[1] & s[3] ) ) : r == 1 ? ( ( s[1] & s[2] ) | ( s[1] & s[3] ) | ( s[2] & s[3] ) ) + 0x5a827999 : ( s[1] ^ s[2] ^ s[3] ) + 0x6ed9eba1;
			t = s[0] + f + x[k]; k = shift[r][i & 3]; t = t << k | t >> ( 32 - k ); s[0] = s[3]; s[3] = s[2]; s[2] = s[1]; s[1] = t;
		}
		for ( i = 0 ; i < 4 ; i++ ) s[i] += o[i];
	}
	return s[0] ^ s[1] ^ s[2] ^ s[3];
}

void WriteBSPFile( const char *filename ) {
	dheader_t h; FILE *f; int i; static const byte zero[4];
	memset( &h, 0, sizeof(h) ); h.ident = BSP_IDENT; h.version = BSP_VERSION; h.checksum = bspChecksum;
	f = SafeOpenWrite( filename ); SafeWrite( f, &h, sizeof(h) );
	for ( i = 0 ; i < LUMP_DUMMY ; i++ ) {
		int l = *lumpDefs[i].num * lumpDefs[i].size; h.lumps[i].fileofs = ftell( f ); h.lumps[i].filelen = l;
		SafeWrite( f, lumpDefs[i].data, l ); SafeWrite( f, zero, -l & 3 );
	}
	SafeWrite( f, bspTail, numTailBytes ); bspChecksum = h.checksum = HeaderChecksum( &h );
	fseek( f, 0, SEEK_SET ); SafeWrite( f, &h, sizeof(h) ); fclose( f );
}

void PrintBSPFileSizes( void ) {
	int i; for ( i = 0 ; i < LUMP_DUMMY ; i++ ) printf( "%8i %-16s %9i\n", *lumpDefs[i].num, lumpDefs[i].name, *lumpDefs[i].num * lumpDefs[i].size );
}
int			num_entities;
entity_t	entities[MAX_MAP_ENTITIES];

void StripTrailing( char *e ) {
	char	*s;

	s = e + strlen(e)-1;
	while (s >= e && *s <= 32)
	{
		*s = 0;
		s--;
	}
}

/*
=================
ParseEpair
=================
*/
epair_t *ParseEpair( void ) {
	epair_t	*e;

	e = malloc( sizeof(epair_t) );
	memset( e, 0, sizeof(epair_t) );
	
	if ( strlen(token) >= MAX_KEY-1 ) {
		Error ("ParseEpar: token too long");
	}
	e->key = copystring( token );
	GetToken( qfalse );
	if ( strlen(token) >= MAX_VALUE-1 ) {
		Error ("ParseEpar: token too long");
	}
	e->value = copystring( token );

	// strip trailing spaces that sometimes get accidentally
	// added in the editor
	StripTrailing( e->key );
	StripTrailing( e->value );

	return e;
}


/*
================
ParseEntity
================
*/
qboolean	ParseEntity( void ) {
	epair_t		*e;
	entity_t	*mapent;

	if ( !GetToken (qtrue) ) {
		return qfalse;
	}

	if ( strcmp (token, "{") ) {
		Error ("ParseEntity: { not found");
	}
	if ( num_entities == MAX_MAP_ENTITIES ) {
		Error ("num_entities == MAX_MAP_ENTITIES");
	}
	mapent = &entities[num_entities];
	num_entities++;

	do {
		if ( !GetToken (qtrue) ) {
			Error ("ParseEntity: EOF without closing brace");
		}
		if ( !strcmp (token, "}") ) {
			break;
		}
		e = ParseEpair ();
		e->next = mapent->epairs;
		mapent->epairs = e;
	} while (1);
	
	return qtrue;
}

/*
================
ParseEntities

Parses the dentdata string into entities
================
*/
void ParseEntities( void ) {
	num_entities = 0;
	ParseFromMemory( dentdata, entdatasize );

	while ( ParseEntity () ) {
	}	
}


/*
================
UnparseEntities

Generates the dentdata string from all the entities
This allows the utilities to add or remove key/value pairs
to the data created by the map editor.
================
*/
void UnparseEntities( void ) {
	char	*buf, *end;
	epair_t	*ep;
	char	line[2048];
	int		i;
	char	key[1024], value[1024];

	buf = dentdata;
	end = buf;
	*end = 0;
	
	for (i=0 ; i<num_entities ; i++) {
		ep = entities[i].epairs;
		if ( !ep ) {
			continue;	// ent got removed
		}
		
		strcat (end,"{\n");
		end += 2;
				
		for ( ep = entities[i].epairs ; ep ; ep=ep->next ) {
			strcpy (key, ep->key);
			StripTrailing (key);
			strcpy (value, ep->value);
			StripTrailing (value);
				
			sprintf (line, "\"%s\" \"%s\"\n", key, value);
			strcat (end, line);
			end += strlen(line);
		}
		strcat (end,"}\n");
		end += 2;

		if (end > buf + MAX_MAP_ENTSTRING) {
			Error ("Entity text too long");
		}
	}
	entdatasize = end - buf + 1;
}

void PrintEntity( const entity_t *ent ) {
	epair_t	*ep;
	
	printf ("------- entity %p -------\n", ent);
	for (ep=ent->epairs ; ep ; ep=ep->next) {
		printf( "%s = %s\n", ep->key, ep->value );
	}

}

void 	SetKeyValue( entity_t *ent, const char *key, const char *value ) {
	epair_t	*ep;
	
	for ( ep=ent->epairs ; ep ; ep=ep->next ) {
		if ( !strcmp (ep->key, key) ) {
			free (ep->value);
			ep->value = copystring(value);
			return;
		}
	}
	ep = malloc (sizeof(*ep));
	ep->next = ent->epairs;
	ent->epairs = ep;
	ep->key = copystring(key);
	ep->value = copystring(value);
}

const char 	*ValueForKey( const entity_t *ent, const char *key ) {
	epair_t	*ep;
	
	for (ep=ent->epairs ; ep ; ep=ep->next) {
		if (!strcmp (ep->key, key) ) {
			return ep->value;
		}
	}
	return "";
}

vec_t	FloatForKey( const entity_t *ent, const char *key ) {
	const char	*k;
	
	k = ValueForKey( ent, key );
	return atof(k);
}

void 	GetVectorForKey( const entity_t *ent, const char *key, vec3_t vec ) {
	const char	*k;
	double	v1, v2, v3;

	k = ValueForKey (ent, key);

	// scanf into doubles, then assign, so it is vec_t size independent
	v1 = v2 = v3 = 0;
	sscanf (k, "%lf %lf %lf", &v1, &v2, &v3);
	vec[0] = v1;
	vec[1] = v2;
	vec[2] = v3;
}


