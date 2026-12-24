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
/* shaders.c -- what the compiler needs from scripts/*.shader. The surfaceparm rules follow OpenMapCompiler's
 * (GPL-2.0-or-later) and measurements. */
#include "qbsp.h"
#include "gamefs.h"

typedef struct { const char *name; qboolean clearSolid; int surfaceFlags; unsigned contents; } parm_t;
static const parm_t parms[] = {
	{ "water", 1, 0, CONTENTS_WATER }, { "slime", 1, 0, CONTENTS_SLIME }, { "lava", 1, 0, CONTENTS_LAVA },
	{ "playerclip", 1, 0, CONTENTS_PLAYERCLIP }, { "monsterclip", 1, 0, CONTENTS_MONSTERCLIP }, { "fence", 1, 0, CONTENTS_FENCE },
	{ "weaponclip", 1, 0, CONTENTS_WEAPONCLIP }, { "vehicleclip", 1, 0, CONTENTS_VEHICLECLIP }, { "shootonly", 1, 0, CONTENTS_SHOOTONLY },
	{ "nodrop", 1, 0, CONTENTS_NODROP }, { "nonsolid", 1, SURF_NONSOLID, 0 }, { "solid", 0, 0, CONTENTS_SOLID },
	{ "origin", 1, 0, CONTENTS_ORIGIN }, { "trans", 0, 0, CONTENTS_TRANSLUCENT }, { "detail", 0, 0, CONTENTS_DETAIL },
	{ "structural", 0, 0, CONTENTS_STRUCTURAL }, { "areaportal", 1, 0, CONTENTS_AREAPORTAL }, { "fog", 1, 0, CONTENTS_FOG },
	{ "sky", 0, SURF_SKY, 0 }, { "alphashadow", 0, SURF_ALPHASHADOW, 0 }, { "hint", 0, SURF_HINT, 0 }, { "slick", 0, SURF_SLICK, 0 },
	{ "noimpact", 0, SURF_NOIMPACT, 0 }, { "nomarks", 0, SURF_NOMARKS, 0 }, { "ladder", 0, SURF_LADDER, 0 }, { "nodamage", 0, SURF_NODAMAGE, 0 },
	{ "nosteps", 0, SURF_NOSTEPS, 0 }, { "paper", 0, SURF_PAPER, 0 }, { "wood", 0, SURF_WOOD, 0 }, { "metal", 0, SURF_METAL, 0 },
	{ "rock", 0, SURF_ROCK, 0 }, { "stone", 0, SURF_ROCK, 0 }, { "dirt", 0, SURF_DIRT, 0 }, { "grill", 0, SURF_GRILL, 0 },
	{ "grass", 0, SURF_GRASS, 0 }, { "mud", 0, SURF_MUD, 0 }, { "puddle", 0, SURF_PUDDLE, 0 }, { "glass", 0, SURF_GLASS, 0 },
	{ "gravel", 0, SURF_GRAVEL, 0 }, { "sand", 0, SURF_SAND, 0 }, { "foliage", 0, SURF_FOLIAGE, 0 }, { "snow", 0, SURF_SNOW, 0 },
	{ "carpet", 0, SURF_CARPET, 0 }, { "nodraw", 0, SURF_NODRAW, 0 }, { "castshadow", 0, SURF_CASTSHADOW, 0 },
	{ "nolightmap", 0, SURF_NOLIGHTMAP, 0 }, { "nodlight", 0, SURF_NODLIGHT, 0 }, { NULL }
};
static qboolean notSolid;	/* within one shader a later `solid` does not bring CONTENTS_SOLID back */
qboolean ApplySurfaceParm( const char *name, qboolean add, int *surfaceFlags, int *contents ) {
	const parm_t *p; for ( p = parms ; p->name ; p++ ) if ( !Q_stricmp( p->name, name ) ) {
		if ( add ) { *surfaceFlags |= p->surfaceFlags; *contents |= p->contents; if ( p->clearSolid ) { *contents &= ~CONTENTS_SOLID; notSolid = qtrue; } }
		else { *surfaceFlags &= ~p->surfaceFlags; *contents &= ~p->contents; }
		return qtrue; }
	return qfalse;
}

static shaderInfo_t *hash[4096];
static void Key( const char *in, char *out ) { int i; char *dot, *sl; for ( i = 0 ; in[i] && i < MAX_QPATH - 1 ; i++ ) out[i] = in[i] == '\\' ? '/' : tolower( (byte)in[i] ); out[i] = 0; sl = strrchr( out, '/' ); dot = strrchr( out, '.' ); if ( dot && ( !sl || dot > sl ) ) *dot = 0; }
static unsigned H( const char *s ) { unsigned h = 0; for ( ; *s ; s++ ) h = h * 31 + (byte)*s; return h & 4095; }
static shaderInfo_t *Find( const char *k ) { shaderInfo_t *s; for ( s = hash[H( k )] ; s ; s = s->hashNext ) if ( !strcmp( s->key, k ) ) return s; return NULL; }
static void Finish( shaderInfo_t *si ) { if ( !( si->surfaceFlags & SURF_TYPES ) ) si->surfaceFlags |= SURF_ROCK; if ( !strcmp( si->key, "textures/common/nodraw" ) ) strcpy( si->fenceMask, "ignore" ); }
static shaderInfo_t *New( const char *n ) { shaderInfo_t *si = calloc( 1, sizeof(*si) ); char *dot, *sl; Key( n, si->key ); strncpy( si->shader, n, MAX_QPATH - 1 ); sl = strrchr( si->shader, '/' ); dot = strrchr( si->shader, '.' ); if ( dot && ( !sl || dot > sl ) ) *dot = 0; si->contents = CONTENTS_SOLID; return si; }
static void Link( shaderInfo_t *si ) { unsigned h = H( si->key ); si->hashNext = hash[h]; hash[h] = si; }

shaderInfo_t *ShaderInfoForShader( const char *shader ) { char k[MAX_QPATH]; shaderInfo_t *si; Key( shader, k ); si = Find( k ); if ( !si ) { si = New( shader ); Finish( si ); Link( si ); } return si; }

static void ParseFile( char *buf, int len ) {
	ParseFromMemory( buf, len );
	while ( GetToken( qtrue ) ) {
		char k[MAX_QPATH]; shaderInfo_t *si; int depth = 1; Key( token, k ); si = New( token ); si->defined = qtrue; notSolid = qfalse;
		if ( !GetToken( qtrue ) || strcmp( token, "{" ) ) { free( si ); continue; }
		while ( depth && GetToken( qtrue ) ) {
			if ( !strcmp( token, "{" ) ) { depth++; continue; }
			if ( !strcmp( token, "}" ) ) { if ( !--depth && notSolid ) si->contents &= ~CONTENTS_SOLID; continue; }
			if ( depth != 1 ) continue;
			if ( !Q_stricmp( token, "surfaceparm" ) && TokenAvailable() ) { int f = 0; GetToken( qfalse ); ApplySurfaceParm( token, qtrue, &f, &si->contents ); if ( f & SURF_TYPES ) si->surfaceFlags &= ~SURF_TYPES; /* the last material counts */ si->surfaceFlags |= f; }
			else if ( !Q_stricmp( token, "qer_editorimage" ) && TokenAvailable() ) { GetToken( qfalse ); strncpy( si->editorimage, token, MAX_QPATH - 1 ); strcpy( si->fenceMask, si->editorimage ); }
			else if ( !Q_stricmp( token, "q3map_surfacelight" ) && TokenAvailable() ) { GetToken( qfalse ); si->surfaceLight = atoi( token ); }
			else if ( !Q_stricmp( token, "cull" ) && TokenAvailable() ) { GetToken( qfalse ); if ( !Q_stricmp( token, "none" ) || !Q_stricmp( token, "disable" ) || !Q_stricmp( token, "twosided" ) ) { si->surfaceFlags |= SURF_BACKSIDE; si->twoSided = qtrue; } else if ( !Q_stricmp( token, "back" ) || !Q_stricmp( token, "backside" ) || !Q_stricmp( token, "backsided" ) ) si->surfaceFlags |= SURF_BACKSIDE; }
			while ( TokenAvailable() ) GetToken( qfalse );
		}
		Finish( si ); if ( Find( k ) ) free( si ); else Link( si );	/* the first definition counts */
	}
}
void LoadShaderInfo( void ) { char **l, p[1024]; int i, n = FS_ListFiles( "scripts", ".shader", &l ); for ( i = 0 ; i < n ; i++ ) { void *b; int len; snprintf( p, sizeof(p), "scripts/%s", l[i] ); len = FS_ReadFile( p, &b ); if ( len > 0 ) ParseFile( b, len ); } }

static qboolean Size( const byte *d, int n, int *w, int *h ) {
	if ( n > 3 && d[0] == 0xff && d[1] == 0xd8 ) { int o = 2; while ( o + 9 < n && d[o] == 0xff ) { int m = d[o+1]; if ( m >= 0xc0 && m <= 0xcf && m != 0xc4 && m != 0xc8 && m != 0xcc ) { *h = d[o+5] << 8 | d[o+6]; *w = d[o+7] << 8 | d[o+8]; return *w && *h; } o += 2 + ( d[o+2] << 8 | d[o+3] ); } return qfalse; }
	if ( n < 18 ) return qfalse; *w = d[12] | d[13] << 8; *h = d[14] | d[15] << 8; return *w && *h;
}
void ImageSizeForShader( shaderInfo_t *si, int *width, int *height ) {
	if ( !si->width ) { const char *names[2]; int i, k; names[0] = si->editorimage; names[1] = si->shader;
		for ( i = 0 ; i < 2 && !si->width ; i++ ) { char s[MAX_QPATH+8]; char *dot; if ( !names[i][0] ) continue; strcpy( s, names[i] ); dot = strrchr( s, '.' ); if ( dot ) *dot = 0; dot = s + strlen( s );
			for ( k = 0 ; k < 2 && !si->width ; k++ ) { byte *d; int n, w, h; strcpy( dot, k ? ".jpg" : ".tga" ); n = FS_ReadFile( s, (void **)&d ); if ( n > 0 ) { if ( Size( d, n, &w, &h ) ) { si->width = w; si->height = h; } free( d ); } } }
		if ( !si->width ) si->width = si->height = 64; }
	*width = si->width; *height = si->height;
}
