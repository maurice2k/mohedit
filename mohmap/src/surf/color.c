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
/* color.c -- the color of a shader's image, from id's shaders.c (LoadShaderImage) and jpgload.cpp. Changed: the game's
 * paks, any number of color channels, only the color is kept. */
#include "surf.h"
#include "gamefs.h"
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

void ShaderColor( const shaderInfo_t *si, vec3_t color ) {
	static struct { const shaderInfo_t *si; vec3_t color; } known[4096]; static int numKnown;
	const char *names[2]; int i, k, n = 0; byte *d, *px = NULL; float sum[3] = { 0, 0, 0 }, max, scale;
	for ( i = 0 ; i < numKnown ; i++ ) if ( known[i].si == si ) { VectorCopy( known[i].color, color ); return; }
	names[0] = si->editorimage; names[1] = si->shader;
	for ( i = 0 ; i < 2 && !px ; i++ ) {
		char s[MAX_QPATH+8], *dot; if ( !names[i][0] ) continue;
		strcpy( s, names[i] ); dot = strrchr( s, '.' ); if ( dot && !strchr( dot, '/' ) ) *dot = 0; dot = s + strlen( s );
		for ( k = 0 ; k < 2 && !px ; k++ ) { int len; strcpy( dot, k ? ".tga" : ".jpg" ); len = FS_ReadFile( s, (void **)&d ); if ( len <= 18 ) continue; px = d[0] == 0xff && d[1] == 0xd8 ? Jpg( d, len, &n ) : Tga( d, len, &n ); free( d ); }
	}
	if ( px ) for ( i = 0 ; i < n ; i++ ) { sum[0] += px[i*4]; sum[1] += px[i*4+1]; sum[2] += px[i*4+2]; }
	free( px );
	max = sum[0]; if ( sum[1] > max ) max = sum[1]; if ( sum[2] > max ) max = sum[2];
	if ( !n ) { VectorClear( color ); }	/* no image */
	else if ( max == 0 ) color[0] = color[1] = color[2] = 1.0; else { scale = 1.0 / max; VectorScale( sum, scale, color ); }
	if ( numKnown < 4096 ) { known[numKnown].si = si; VectorCopy( color, known[numKnown].color ); numKnown++; }
}
