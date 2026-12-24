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
/* statics.c -- static_ entities. Their collision map is read like any map, in the model's own place, then its
 * brushes are moved to where the model stands and join the world as detail. */
#include "qbsp.h"
#include "gamefs.h"

extern qboolean inModel; void AddBrushBevels( void );
int numMapStatics; mapStatic_t mapStatics[MAX_MAP_STATICS];

static void Vec( const char *s, vec3_t v ) { double a = 0, b = 0, c = 0; sscanf( s, "%lf %lf %lf", &a, &b, &c ); v[0] = a; v[1] = b; v[2] = c; }
/* scale, then rotate by pitch, yaw, roll, then move */
void AnglesToAxis( const vec3_t angles, vec3_t axis[3] ) {
	/* measured: the factor is a float; EA's build takes the sine of the unrounded product and the cosine of the
	 * float it was stored in */
	const double rad = (float)( Q_PI / 180 ); float sp, cp, sy, cy, sr, cr, a;
	sy = sin( angles[1] * rad ); a = angles[1] * rad; cy = cos( a );
	sp = sin( angles[0] * rad ); a = angles[0] * rad; cp = cos( a );
	sr = sin( angles[2] * rad ); a = angles[2] * rad; cr = cos( a );
	axis[0][0] = cp*cy; axis[0][1] = cp*sy; axis[0][2] = 0 - sp;
	{ float srsp = sr*sp, crsp = cr*sp;
	axis[1][0] = srsp*cy - cr*sy; axis[1][1] = srsp*sy + cr*cy; axis[1][2] = sr*cp;
	axis[2][0] = crsp*cy + sr*sy; axis[2][1] = crsp*sy - sr*cy; axis[2][2] = cr*cp; }
}
static void PlaceBrush( bspbrush_t *b, const mapStatic_t *m ) {
	int i, k, j, n = 0; vec3_t normal, axisT[3]; float dist;
	for ( i = 0 ; i < 3 ; i++ ) for ( k = 0 ; k < 3 ; k++ ) axisT[k][i] = m->axis[i][k];
	memcpy( buildBrush, b, (byte *)b->sides - (byte *)b );
	for ( i = 0 ; i < b->numsides ; i++ ) { side_t *s = &b->sides[i], *d; plane_t *p = &mapplanes[s->planenum]; 
		if ( s->bevel ) continue; d = &buildBrush->sides[n++]; *d = *s; d->winding = NULL;
		/* a point of the plane is scaled, turned and moved, each step stored as floats: this gives EA's exact planes */
		{ vec3_t q, r;
		for ( k = 0 ; k < 3 ; k++ ) normal[k] = p->normal[0] * m->axis[0][k] + p->normal[1] * m->axis[1][k] + p->normal[2] * m->axis[2][k];
		for ( k = 0 ; k < 3 ; k++ ) { q[k] = p->normal[k] * p->dist; q[k] = q[k] * m->scale; }
		for ( k = 0 ; k < 3 ; k++ ) { r[k] = q[0] * m->axis[0][k] + q[1] * m->axis[1][k] + q[2] * m->axis[2][k]; r[k] = r[k] + m->origin[k]; }
		dist = DotProduct( r, normal ); }
		d->planenum = FindFloatPlane( normal, dist );
		for ( j = 0 ; j < 2 ; j++ ) { const vec_t *v = s->vecs[j]; vec3_t r;
			for ( k = 0 ; k < 3 ; k++ ) { r[k] = DotProduct( v, axisT[k] ); r[k] = r[k] / m->scale; }
			d->vecs[j][3] = v[3] - DotProduct( r, m->origin ); VectorCopy( r, d->vecs[j] ); } }
	buildBrush->numsides = n;
	if ( !CreateBrushWindings( buildBrush ) ) return;
	AddBrushBevels();
	b = CopyBrush( buildBrush ); b->original = b; b->detail = qtrue; b->contents |= CONTENTS_DETAIL; b->next = entities[0].brushes; entities[0].brushes = b;
}
void TakeStaticModels( void ) {
	int i, n = 1; entity_t *e;
	for ( i = 1 ; i < num_entities ; i++ ) {
		const char *model, *a; mapStatic_t *m; char path[1024]; void *buf; int len, first; e = &entities[i];
		if ( strncmp( ValueForKey( e, "classname" ), "static_", 7 ) || e->brushes || e->patches ) { entities[n++] = *e; continue; }
		model = ValueForKey( e, "model" ); if ( !model[0] ) { _printf( "%s without a model\n", ValueForKey( e, "classname" ) ); continue; }
		if ( strlen( model ) >= 128 ) Error( "model name too long: %s", model ); if ( numMapStatics == MAX_MAP_STATICS ) Error( "MAX_MAP_STATICS" );
		m = &mapStatics[numMapStatics++]; memset( m, 0, sizeof(*m) ); strcpy( m->model, model ); Vec( ValueForKey( e, "origin" ), m->origin ); Vec( ValueForKey( e, "angles" ), m->angles );
		a = ValueForKey( e, "angle" ); if ( a[0] ) { float y = atof( a ); if ( y == -1 ) m->angles[0] = -90; else if ( y == -2 ) m->angles[0] = 90; else if ( y ) m->angles[1] = y; }
		a = ValueForKey( e, "scale" ); m->scale = a[0] ? atof( a ) : 1; m->spawnflags = atoi( ValueForKey( e, "spawnflags" ) ); AnglesToAxis( m->angles, m->axis ); VectorCopy( m->origin, m->mins ); VectorCopy( m->origin, m->maxs );
		if ( m->spawnflags & 1 ) continue;
		snprintf( path, sizeof(path), "models/%s", model ); len = strlen( path ); if ( len > 4 && !Q_stricmp( path + len - 4, ".tik" ) ) path[len-4] = 0; strcat( path, ".map" );
		len = FS_ReadFile( path, &buf ); if ( len <= 0 ) continue;
		first = num_entities; if ( first >= MAX_MAP_ENTITIES - 64 ) Error( "MAX_MAP_ENTITIES" ); inModel = qtrue; ParseFromMemory( buf, len ); while ( ParseMapEntity() ) ; inModel = qfalse;
		for ( ; first < num_entities ; num_entities-- ) ;
		{ entity_t *q; for ( q = &entities[first] ; q <= mapent ; q++ ) { bspbrush_t *b, *next; for ( b = q->brushes ; b ; b = next ) { next = b->next; PlaceBrush( b, m ); } memset( q, 0, sizeof(*q) ); } }
	}
	num_entities = n;
}
