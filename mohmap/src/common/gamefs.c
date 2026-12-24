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
/* gamefs.c -- see gamefs.h. Own code, with a small inflate after RFC 1951. */
#include <ctype.h>
#include "gamefs.h"
#include <dirent.h>
#include <sys/stat.h>
#include <stdint.h>

typedef struct { char *name; int pak, method, csize, size; uint32_t at; int next; } entry_t;
static char base[1024]; static FILE *paks[256]; static char *pakNames[256]; static int numPaks; static entry_t *ents; static int numEnts, maxEnts; static int hash[65536];
static unsigned HashName( const char *s ) { unsigned h = 0; for ( ; *s ; s++ ) h = h * 31 + (byte)*s; return h & 65535; }
static void CleanName( const char *in, char *out ) { int i = 0; if ( *in == '/' || *in == '\\' ) in++; for ( ; *in && i < 1000 ; in++ ) { char c = *in == '\\' ? '/' : tolower( (byte)*in ); if ( c == '/' && i && out[i-1] == '/' ) continue; out[i++] = c; } out[i] = 0; }
static unsigned U16( const byte *p ) { return p[0] | p[1] << 8; }
static uint32_t U32( const byte *p ) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }

typedef struct { const byte *in; int len, pos; uint32_t bits; int n; byte *out; int size, at; } inf_t;
typedef struct { short count[16], sym[320]; } huff_t;
static int Bits( inf_t *s, int k ) { while ( s->n < k ) { if ( s->pos >= s->len ) return -1; s->bits |= (uint32_t)s->in[s->pos++] << s->n; s->n += 8; } { int v = s->bits & ( ( 1u << k ) - 1 ); s->bits >>= k; s->n -= k; return v; } }
static void Build( huff_t *h, const byte *len, int n ) { short off[16]; int i; memset( h->count, 0, sizeof(h->count) ); for ( i = 0 ; i < n ; i++ ) h->count[len[i]]++; h->count[0] = 0; off[1] = 0; for ( i = 1 ; i < 15 ; i++ ) off[i+1] = off[i] + h->count[i]; for ( i = 0 ; i < n ; i++ ) if ( len[i] ) h->sym[off[len[i]]++] = i; }
static int Sym( inf_t *s, huff_t *h ) { int code = 0, first = 0, idx = 0, l; for ( l = 1 ; l < 16 ; l++ ) { int b = Bits( s, 1 ), c = h->count[l]; if ( b < 0 ) return -1; code |= b; if ( code - c < first ) return h->sym[idx + code - first]; idx += c; first = ( first + c ) << 1; code <<= 1; } return -1; }
static qboolean Inflate( const byte *in, int len, byte *out, int size ) {
	static const short lb[] = {3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258}, le[] = {0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0};
	static const short db[] = {1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577}, de[] = {0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13};
	static const byte ord[] = {16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15};
	inf_t s; int last; memset( &s, 0, sizeof(s) ); s.in = in; s.len = len; s.out = out; s.size = size;
	do {
		int type; last = Bits( &s, 1 ); type = Bits( &s, 2 ); if ( last < 0 || type < 0 || type == 3 ) return qfalse;
		if ( !type ) { int l; s.n = 0; s.bits = 0; if ( s.pos + 4 > len ) return qfalse; l = U16( in + s.pos ); s.pos += 4; if ( s.pos + l > len || s.at + l > size ) return qfalse; memcpy( out + s.at, in + s.pos, l ); s.at += l; s.pos += l; continue; }
		{ huff_t lit, dst; byte lens[320]; int i, v;
		if ( type == 1 ) { for ( i = 0 ; i < 288 ; i++ ) lens[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8; Build( &lit, lens, 288 ); for ( i = 0 ; i < 30 ; i++ ) lens[i] = 5; Build( &dst, lens, 30 ); }
		else { int nl = Bits( &s, 5 ) + 257, nd = Bits( &s, 5 ) + 1, nc = Bits( &s, 4 ) + 4; if ( nl > 286 || nd > 30 ) return qfalse; memset( lens, 0, sizeof(lens) ); for ( i = 0 ; i < nc ; i++ ) lens[ord[i]] = Bits( &s, 3 ); Build( &lit, lens, 19 );
			for ( i = 0 ; i < nl + nd ; ) { int p = 0, r; v = Sym( &s, &lit ); if ( v < 0 ) return qfalse; if ( v < 16 ) { lens[i++] = v; continue; } if ( v == 16 ) { if ( !i ) return qfalse; p = lens[i-1]; r = 3 + Bits( &s, 2 ); } else if ( v == 17 ) r = 3 + Bits( &s, 3 ); else r = 11 + Bits( &s, 7 ); if ( i + r > nl + nd ) return qfalse; while ( r-- ) lens[i++] = p; }
			{ huff_t t; Build( &t, lens, nl ); Build( &dst, lens + nl, nd ); lit = t; } }
		for ( ;; ) { int l, d; v = Sym( &s, &lit ); if ( v < 0 ) return qfalse; if ( v < 256 ) { if ( s.at >= size ) return qfalse; out[s.at++] = v; continue; } if ( v == 256 ) break; v -= 257; if ( v > 28 ) return qfalse; l = lb[v] + Bits( &s, le[v] ); v = Sym( &s, &dst ); if ( v < 0 || v > 29 ) return qfalse; d = db[v] + Bits( &s, de[v] ); if ( d > s.at || s.at + l > size ) return qfalse; while ( l-- ) { out[s.at] = out[s.at - d]; s.at++; } } }
	} while ( !last );
	return s.at == size;
}
static void AddPak( const char *path, const char *file ) {
	FILE *f = fopen( path, "rb" ); byte *t, *d; long size; int n, i, e = -1; uint32_t len, off, o; if ( !f ) return; if ( numPaks == 256 ) Error( "Too many paks" );
	fseek( f, 0, SEEK_END ); size = ftell( f ); n = size < 65557 ? size : 65557; t = malloc( n ); fseek( f, size - n, SEEK_SET ); if ( (int)fread( t, 1, n, f ) != n ) { fclose( f ); free( t ); return; }
	for ( i = n - 22 ; i >= 0 ; i-- ) if ( U32( t + i ) == 0x06054b50 ) { e = i; break; } if ( e < 0 ) { fclose( f ); free( t ); return; } len = U32( t + e + 12 ); off = U32( t + e + 16 ); free( t );
	if ( off > (uint32_t)size || len > size - off ) { fclose( f ); return; } d = malloc( len + 1 ); fseek( f, off, SEEK_SET ); if ( fread( d, 1, len, f ) != len ) { free( d ); fclose( f ); return; }
	for ( o = 0 ; o + 46 <= len && U32( d + o ) == 0x02014b50 ; ) { int nl = U16( d + o + 28 ); char raw[1024], nm[1024]; unsigned h; if ( o + 46 + nl > len ) break; if ( nl < 1000 && nl && d[o + 46 + nl - 1] != '/' ) { memcpy( raw, d + o + 46, nl ); raw[nl] = 0; CleanName( raw, nm );
			if ( numEnts == maxEnts ) { maxEnts = maxEnts ? maxEnts * 2 : 65536; ents = realloc( ents, maxEnts * sizeof(entry_t) ); } h = HashName( nm );
			{ entry_t *x = &ents[numEnts]; x->name = copystring( nm ); x->pak = numPaks; x->method = U16( d + o + 10 ); x->csize = U32( d + o + 20 ); x->size = U32( d + o + 24 ); x->at = U32( d + o + 42 ); x->next = hash[h]; hash[h] = ++numEnts; } }
		o += 46 + nl + U16( d + o + 30 ) + U16( d + o + 32 ); }
	free( d ); pakNames[numPaks] = copystring( file ); paks[numPaks++] = f;
}
/* id's Q_stricmp only says whether two names differ */
static int CmpNames( const void *a, const void *b ) { const char *s = *(char **)a, *t = *(char **)b; while ( *s && tolower( *(byte *)s ) == tolower( *(byte *)t ) ) s++, t++; return tolower( *(byte *)s ) - tolower( *(byte *)t ); }
/* EA's own paks: Pak0.pk3, pak6.pk3, Pak6De.pk3 */
static qboolean IsStock( const char *s ) { int k; if ( Q_strncasecmp( (char *)s, "pak", 3 ) || !isdigit( (byte)s[3] ) ) return qfalse; for ( k = 3 ; isdigit( (byte)s[k] ) ; k++ ) ; for ( ; isalpha( (byte)s[k] ) ; k++ ) ; return !Q_stricmp( (char *)s + k, ".pk3" ); }
static void AddPaks( const char *folder, qboolean stock ) {
	DIR *d = opendir( folder ); struct dirent *e; char *l[1024], p[2200]; int n = 0, i; if ( !d ) Error( "No folder %s", folder );
	while ( ( e = readdir( d ) ) && n < 1024 ) { int k = strlen( e->d_name ); if ( k > 4 && !Q_stricmp( e->d_name + k - 4, ".pk3" ) && ( !stock || IsStock( e->d_name ) ) ) l[n++] = copystring( e->d_name ); } closedir( d );
	qsort( l, n, sizeof(l[0]), CmpNames ); for ( i = 0 ; i < n ; i++ ) { snprintf( p, sizeof(p), "%s%s", folder, l[i] ); AddPak( p, l[i] ); }
}
static void MainOf( const char *dir, char *out ) { int i; if ( strlen( dir ) > 1000 ) Error( "Path too long" ); strcpy( out, dir ); i = strlen( out ); if ( i && out[i-1] != '/' && out[i-1] != '\\' ) strcat( out, "/" ); strcat( out, "main/" ); }
/* The paks of the game itself, read where they are. Call it before FS_Init: what comes later wins. */
void FS_AddStock( const char *dir ) { char p[1024]; MainOf( dir, p ); AddPaks( p, qtrue ); }
void FS_Init( const char *dir ) { MainOf( dir, base ); AddPaks( base, qfalse ); }
static entry_t *Find( const char *name ) { char nm[1024]; int i; CleanName( name, nm ); for ( i = hash[HashName( nm )] ; i ; i = ents[i-1].next ) if ( !strcmp( ents[i-1].name, nm ) ) return &ents[i-1]; return NULL; }	/* the newest entry comes first */
static FILE *Loose( const char *name ) { char p[2200]; if ( strstr( name, ".." ) ) return NULL; snprintf( p, sizeof(p), "%s%s", base, name ); return fopen( p, "rb" ); }
qboolean FS_Exists( const char *name ) { FILE *f = Loose( name ); if ( f ) { fclose( f ); return qtrue; } return Find( name ) != NULL; }
int FS_ReadFile( const char *name, void **buffer ) {
	FILE *f = Loose( name ); entry_t *e; byte h[30], *c, *b; *buffer = NULL;
	if ( f ) { struct stat st; int n; if ( fstat( fileno( f ), &st ) || ( st.st_mode & S_IFMT ) != S_IFREG ) { fclose( f ); return -1; } n = st.st_size; b = malloc( n + 1 ); if ( (int)fread( b, 1, n, f ) != n ) { fclose( f ); free( b ); return -1; } fclose( f ); b[n] = 0; *buffer = b; return n; }
	e = Find( name ); if ( !e || e->size < 0 || e->csize < 0 ) return -1; f = paks[e->pak]; fseek( f, e->at, SEEK_SET ); if ( fread( h, 1, 30, f ) != 30 ) return -1; fseek( f, e->at + 30 + U16( h + 26 ) + U16( h + 28 ), SEEK_SET ); c = malloc( e->csize + 1 ); if ( (int)fread( c, 1, e->csize, f ) != e->csize ) { free( c ); return -1; }
	c[e->csize] = 0; if ( !e->method ) { *buffer = c; return e->csize; } b = malloc( e->size + 1 ); if ( !Inflate( c, e->csize, b, e->size ) ) { free( b ); free( c ); return -1; } free( c ); b[e->size] = 0; *buffer = b; return e->size;
}
int FS_ListFiles( const char *dir, const char *ext, char ***list ) {
	char want[1024], **l = NULL; int n = 0, max = 0, i, k, dl, xl = strlen( ext ); char p[2200]; DIR *d; struct dirent *e; CleanName( dir, want ); strcat( want, "/" ); dl = strlen( want );
#define ADD(s) { qboolean dup = qfalse; for ( k = 0 ; k < n ; k++ ) if ( !Q_stricmp( l[k], s ) ) dup = qtrue; if ( !dup ) { if ( n == max ) { max = max ? max * 2 : 64; l = realloc( l, max * sizeof(char *) ); } l[n++] = copystring( s ); } }
	snprintf( p, sizeof(p), "%s%s", base, dir ); d = opendir( p ); if ( d ) { while ( ( e = readdir( d ) ) ) { int q = strlen( e->d_name ); if ( q > xl && !Q_stricmp( e->d_name + q - xl, ext ) ) ADD( e->d_name ); } closedir( d ); }
	for ( i = 0 ; i < numEnts ; i++ ) { char *s = ents[i].name; int q = strlen( s ); if ( !strncmp( s, want, dl ) && q > dl + xl && !strchr( s + dl, '/' ) && !Q_stricmp( s + q - xl, ext ) ) ADD( s + dl ); }
	*list = l; return n;
}
