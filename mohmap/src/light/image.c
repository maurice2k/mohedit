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
/* image.c -- the textures: their mean colour and their holes. Reading the images is the same as in surf/color.c. */
#include "light.h"
#include <jpeglib.h>

/* n * 4 bytes, red first. The file's last row comes first, as id's LoadTGA does it: the sums below are not exact, so the
 * order counts. */
static byte *Tga( const byte *d, int len, int *n ) {
	int w = d[12] | d[13] << 8, h = d[14] | d[15] << 8, bp = d[16] >> 3, o = 18 + d[0], i = 0, k; byte *out;
	*n = w * h; if ( len < 18 || ( d[2] != 2 && d[2] != 3 && d[2] != 10 ) || !*n || !bp ) return NULL;
	out = calloc( *n, 4 );
#define PIX { byte *q = &out[4 * ( ( h - 1 - i / w ) * w + i % w )]; i++; if ( bp == 1 ) q[0] = q[1] = q[2] = d[o]; else { q[0] = d[o+2]; q[1] = d[o+1]; q[2] = d[o]; } q[3] = bp == 4 ? d[o+3] : 255; }
	if ( d[2] != 10 ) while ( i < *n && o + bp <= len ) { PIX o += bp; }
	else while ( i < *n && o < len ) { int c = d[o++]; for ( k = c & 127 ; k >= 0 && i < *n && o + bp <= len ; k-- ) { PIX if ( !( c & 128 ) || !k ) o += bp; } }
	return out;
}
static byte *Jpg( byte *d, int len, int *n ) {
	struct jpeg_decompress_struct c; struct jpeg_error_mgr err; byte *raw, *out; int i, k, m;
	c.err = jpeg_std_error( &err ); jpeg_create_decompress( &c ); jpeg_stdio_src( &c, d, len ); jpeg_read_header( &c, TRUE ); jpeg_start_decompress( &c );
	*n = c.output_width * c.output_height; m = c.output_components; raw = malloc( *n * m + 1 );
	while ( c.output_scanline < c.output_height ) { JSAMPROW row = raw + c.output_scanline * c.output_width * m; jpeg_read_scanlines( &c, &row, 1 ); }
	jpeg_finish_decompress( &c ); jpeg_destroy_decompress( &c );
	if ( m == 4 ) return raw;
	out = malloc( *n * 4 ); for ( i = 0 ; i < *n ; i++ ) { for ( k = 0 ; k < 3 ; k++ ) out[4*i+k] = raw[m * i + ( m == 3 ? k : 0 )]; out[4*i+3] = 255; }
	free( raw ); return out;
}

/* what only the light needs from the shaders */
typedef struct { char key[MAX_QPATH], image[MAX_QPATH]; float reflect; } lightKey_t; static lightKey_t *keys; static int numKeys = -1;
static const lightKey_t *KeysOf( const shaderInfo_t *si ) {
	int i; if ( numKeys < 0 ) { char **l, p[1024]; int n = FS_ListFiles( "scripts", ".shader", &l ); numKeys = 0;
		for ( i = 0 ; i < n ; i++ ) { void *b; int len, depth = 0; char name[MAX_QPATH] = ""; lightKey_t *k = NULL; snprintf( p, sizeof( p ), "scripts/%s", l[i] ); len = FS_ReadFile( p, &b ); if ( len <= 0 ) continue; ParseFromMemory( b, len );
			while ( GetToken( qtrue ) ) { if ( !strcmp( token, "{" ) ) { depth++; continue; } if ( !strcmp( token, "}" ) ) { depth--; k = NULL; continue; } if ( !depth ) { char *c; strncpy( name, token, MAX_QPATH - 1 ); for ( c = name ; *c ; c++ ) *c = *c == '\\' ? '/' : tolower( *c ); continue; }
				if ( depth == 1 && ( !Q_stricmp( token, "q3map_lightimage" ) || !Q_stricmp( token, "q3map_reflectivity" ) ) && TokenAvailable() ) { qboolean image = tolower( token[6] ) == 'l'; GetToken( qfalse ); if ( !k ) { keys = realloc( keys, ( numKeys + 1 ) * sizeof( *keys ) ); k = &keys[numKeys++]; memset( k, 0, sizeof( *k ) ); strcpy( k->key, name ); k->reflect = 1; } if ( image ) strncpy( k->image, token, MAX_QPATH - 1 ); else k->reflect = atof( token ) / 100; }
				while ( TokenAvailable() ) GetToken( qfalse ); } } }
	for ( i = 0 ; i < numKeys ; i++ ) if ( !strcmp( keys[i].key, si->key ) ) return &keys[i]; return NULL;
}
typedef struct { const shaderInfo_t *si; byte *px; int w, h; float mean[3]; } picture_t; static picture_t *pictures[MAX_MAP_SHADERS]; static int numPictures;
static picture_t *PictureOf( const shaderInfo_t *si ) {	/* not for several threads at once */
	int i, k, n = 0; picture_t *p; const char *names[3]; const lightKey_t *key; double sum[3] = { 0, 0, 0 };
	for ( i = 0 ; i < numPictures ; i++ ) if ( pictures[i]->si == si ) return pictures[i];
	p = pictures[numPictures++] = calloc( 1, sizeof( *p ) ); p->si = si; key = KeysOf( si ); names[0] = key ? key->image : ""; names[1] = si->editorimage; names[2] = si->shader;
	for ( i = 0 ; i < 3 && !p->px ; i++ ) { char s[MAX_QPATH+8], *dot; if ( !names[i][0] ) continue; strcpy( s, names[i] ); dot = strrchr( s, '.' ); if ( dot && !strchr( dot, '/' ) ) *dot = 0; dot = s + strlen( s );
		for ( k = 0 ; k < 2 && !p->px ; k++ ) { byte *d; int len; strcpy( dot, k ? ".tga" : ".jpg" ); len = FS_ReadFile( s, (void **)&d ); if ( len <= 18 ) continue;
			if ( d[0] == 0xff && d[1] == 0xd8 ) { int o = 2; p->px = Jpg( d, len, &n ); while ( o + 9 < len && d[o] == 0xff ) { int m = d[o+1]; if ( m >= 0xc0 && m <= 0xcf && m != 0xc4 && m != 0xc8 && m != 0xcc ) { p->h = d[o+5] << 8 | d[o+6]; p->w = d[o+7] << 8 | d[o+8]; break; } o += 2 + ( d[o+2] << 8 | d[o+3] ); } }
			else { p->px = Tga( d, len, &n ); p->w = d[12] | d[13] << 8; p->h = d[14] | d[15] << 8; } free( d ); } }
	if ( p->px && n ) { for ( i = 0 ; i < n ; i++ ) for ( k = 0 ; k < 3 ; k++ ) sum[k] += p->px[i*4+k]; for ( k = 0 ; k < 3 ; k++ ) p->mean[k] = sum[k] / n / 255; } else p->px = NULL;
	return p;
}
/* black without an image */
void MeanColor( const shaderInfo_t *si, vec3_t color ) { const picture_t *p = PictureOf( si ); VectorCopy( p->mean, color ); }
float ReflectOf( const shaderInfo_t *si ) { const lightKey_t *k = KeysOf( si ); return k ? k->reflect : 1; }
const byte *AlphaOf( const shaderInfo_t *si, int *w, int *h ) { const picture_t *p = PictureOf( si ); byte *a; int i, n; if ( !p->px || p->w < 1 || p->h < 1 ) return NULL; n = p->w * p->h; a = malloc( n ); for ( i = 0 ; i < n ; i++ ) a[i] = p->px[4 * i + 3]; *w = p->w; *h = p->h; return a; }
