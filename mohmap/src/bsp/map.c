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
// map.c

/* map.c -- the .map file. id's map.c with MOHAA's face syntax and brush rules. */
#include "qbsp.h"

int			entitySourceBrushes;		// to track editor brush numbers
int			numMapPatches;

#define	PLANE_HASHES	1024
plane_t		*planehash[PLANE_HASHES];
plane_t		mapplanes[MAX_MAP_PLANES];
int			nummapplanes;
vec3_t		map_mins, map_maxs;
entity_t	*mapent;
int		c_boxbevels, c_areaportals, c_detail, c_structural;

// brushes are parsed into a temporary array of sides,
// which will have the bevels added and duplicates
// removed before the final brush is allocated
bspbrush_t	*buildBrush;

int			numVisGroups;
entity_t	visGroups[MAX_VIS_GROUPS];

static int	listOrder;
qboolean	inModel;				// reading the collision map of a static model

void ParseTerrain( void );

/*
=============================================================================

PLANE FINDING

=============================================================================
*/


/*
================
PlaneEqual
================
*/
#define	NORMAL_EPSILON	0.00001
#define	DIST_EPSILON	0.01
qboolean	PlaneEqual (plane_t *p, vec3_t normal, vec_t dist)
{
	if (
	   fabs(p->normal[0] - normal[0]) < NORMAL_EPSILON
	&& fabs(p->normal[1] - normal[1]) < NORMAL_EPSILON
	&& fabs(p->normal[2] - normal[2]) < NORMAL_EPSILON
	&& fabs(p->dist - dist) < DIST_EPSILON )
		return qtrue;
	return qfalse;
}

/*
================
AddPlaneToHash
================
*/
void	AddPlaneToHash (plane_t *p)
{
	int		hash;

	hash = (int)fabs(p->dist) / 8;
	hash &= (PLANE_HASHES-1);

	p->hash_chain = planehash[hash];
	planehash[hash] = p;
}

/*
================
CreateNewFloatPlane
================
*/
int CreateNewFloatPlane (vec3_t normal, vec_t dist)
{
	plane_t	*p, temp;

	if (VectorLength(normal) < 0.5)
	{
		_printf( "FloatPlane: bad normal\n");
		return -1;
	}

	// create a new plane
	if (nummapplanes+2 > MAX_MAP_PLANES)
		Error ("MAX_MAP_PLANES");

	p = &mapplanes[nummapplanes];
	VectorCopy (normal, p->normal);
	p->dist = dist;
	p->type = (p+1)->type = PlaneTypeForNormal (p->normal);

	VectorSubtract (vec3_origin, normal, (p+1)->normal);
	(p+1)->dist = -dist;

	nummapplanes += 2;

	// allways put axial planes facing positive first
	if (p->type < 3)
	{
		if (p->normal[0] < 0 || p->normal[1] < 0 || p->normal[2] < 0)
		{
			// flip order
			temp = *p;
			*p = *(p+1);
			*(p+1) = temp;

			AddPlaneToHash (p);
			AddPlaneToHash (p+1);
			return nummapplanes - 1;
		}
	}

	AddPlaneToHash (p);
	AddPlaneToHash (p+1);
	return nummapplanes - 2;
}

/*
==============
SnapVector
==============
*/
void	SnapVector (vec3_t normal)
{
	int		i;

	for (i=0 ; i<3 ; i++)
	{
		if ( fabs(normal[i] - 1) < NORMAL_EPSILON )
		{
			VectorClear (normal);
			normal[i] = 1;
			break;
		}
		if ( fabs(normal[i] - -1) < NORMAL_EPSILON )
		{
			VectorClear (normal);
			normal[i] = -1;
			break;
		}
	}
}

/*
==============
SnapPlane
==============
*/
void	SnapPlane (vec3_t normal, vec_t *dist)
{
	SnapVector (normal);

	if (fabs(*dist-Q_rint(*dist)) < DIST_EPSILON)
		*dist = Q_rint(*dist);
}

/*
=============
FindFloatPlane

=============
*/
int		FindFloatPlane (vec3_t normal, vec_t dist)
{
	int		i;
	plane_t	*p;
	int		hash, h;

	SnapPlane (normal, &dist);
	hash = (int)fabs(dist) / 8;
	hash &= (PLANE_HASHES-1);

	// search the border bins as well
	for (i=-1 ; i<=1 ; i++)
	{
		h = (hash+i)&(PLANE_HASHES-1);
		for (p = planehash[h] ; p ; p=p->hash_chain)
		{
			if (PlaneEqual (p, normal, dist))
				return p-mapplanes;
		}
	}

	return CreateNewFloatPlane (normal, dist);
}

/*
================
MapPlaneFromPoints
================
*/
int MapPlaneFromPoints (vec3_t p0, vec3_t p1, vec3_t p2) {
	vec3_t	t1, t2, normal;
	vec_t	dist;

	VectorSubtract (p0, p1, t1);
	VectorSubtract (p2, p1, t2);
	CrossProduct (t1, t2, normal);
	VectorNormalize (normal, normal);

	dist = DotProduct (p1, normal);		// id: p0

	return FindFloatPlane (normal, dist);
}

//====================================================================

/*
===========
SetBrushContents

Clips, fences and what is translucent are detail. What has nothing else is solid.
===========
*/
void SetBrushContents( bspbrush_t *b ) {
	int			i, contents = 0, how = CONTENTS_DETAIL | CONTENTS_STRUCTURAL | CONTENTS_TRANSLUCENT;

	b->contentShader = b->sides[0].shaderInfo;
	b->allFlags = 0;
	for ( i=0 ; i<b->numsides ; i++ ) {
		contents |= b->sides[i].contents;
		if ( i ) b->allFlags |= b->sides[i].surfaceFlags;
	}
	if ( ( contents & ( CONTENTS_PLAYERCLIP | CONTENTS_MONSTERCLIP | CONTENTS_FENCE ) )
		|| ( ( contents & CONTENTS_TRANSLUCENT ) && !( contents & CONTENTS_STRUCTURAL ) ) ) {
		contents |= CONTENTS_DETAIL;
	}
	if ( contents & CONTENTS_DETAIL ) contents &= ~CONTENTS_STRUCTURAL;
	if ( !( contents & ~how ) && !( b->sides[0].surfaceFlags & SURF_NONSOLID ) ) contents |= CONTENTS_SOLID;

	// EA: a block that only stops bullets does not split the tree either, but is not marked as detail
	b->detail = ( contents & CONTENTS_DETAIL ) != 0 || ( contents & ( CONTENTS_SOLID | CONTENTS_WEAPONCLIP ) ) == CONTENTS_WEAPONCLIP;
	if ( b->detail ) c_detail++; else c_structural++;
	b->opaque = ( contents & CONTENTS_SOLID ) && !( contents & CONTENTS_TRANSLUCENT );
	if ( contents & CONTENTS_AREAPORTAL ) c_areaportals++;
	b->contents = contents;
}

//============================================================================

/*
=================
AddBrushBevels

Adds any additional planes necessary to allow the brush being
built to be expanded against axial bounding boxes
=================
*/
void AddBrushBevels( void ) {
	int		axis, dir;
	int		i, order;
	side_t	sidetemp;
	side_t	*s;
	vec3_t	normal;
	float	dist;

	//
	// add the axial planes
	//
	order = 0;
	for (axis=0 ; axis <3 ; axis++)
	{
		for (dir=-1 ; dir <= 1 ; dir+=2, order++)
		{
			// see if the plane is allready present
			for ( i=0, s=buildBrush->sides ; i < buildBrush->numsides ; i++,s++ ) {
				if (mapplanes[s->planenum].normal[axis] == dir)
					break;
			}

			if (i == buildBrush->numsides )
			{	// add a new side
				if ( buildBrush->numsides == MAX_BUILD_SIDES ) {
					Error( "MAX_BUILD_SIDES" );
				}
				memset( s, 0, sizeof( *s ) );
				buildBrush->numsides++;
				VectorClear (normal);
				normal[axis] = dir;
				if (dir == 1)
					dist = buildBrush->maxs[axis];
				else
					dist = -buildBrush->mins[axis];
				s->planenum = FindFloatPlane (normal, dist);
				s->contents = buildBrush->sides[0].contents;
				s->surfaceFlags = buildBrush->sides[0].surfaceFlags;
				s->shaderInfo = buildBrush->sides[0].shaderInfo;
				s->density = buildBrush->sides[0].density;
				s->bevel = qtrue;
				c_boxbevels++;
			}

			// if the plane is not in it canonical order, swap it
			if (i != order)
			{
				sidetemp = buildBrush->sides[order];
				buildBrush->sides[order] = buildBrush->sides[i];
				buildBrush->sides[i] = sidetemp;
			}
		}
	}

	// EA's compiler adds no edge bevels.
}

/*
===============
FinishBrush

Produces a final brush based on the buildBrush->sides array
and links it to the current entity
===============
*/
bspbrush_t *FinishBrush( void ) {
	bspbrush_t	*b;

	// create windings for sides and bounds for brush
	if ( !CreateBrushWindings( buildBrush ) ) {
		// don't keep this brush
		return NULL;
	}

	//
	// origin brushes are removed, but they set the rotation origin for the rest of the brushes in the entity.
	//
	if ( buildBrush->contents & CONTENTS_ORIGIN )
	{
		char	string[64];
		vec3_t	origin;

		if (num_entities == 1) {
			_printf ("Entity %i, Brush %i: origin brushes not allowed in world\n",  num_entities - 1, entitySourceBrushes);
			return NULL;
		}
		VectorAdd (buildBrush->mins, buildBrush->maxs, origin);
		VectorScale (origin, 0.5, origin);
		sprintf (string, "%i %i %i", (int)origin[0], (int)origin[1], (int)origin[2]);
		SetKeyValue (&entities[num_entities - 1], "origin", string);
		VectorCopy (origin, entities[num_entities - 1].origin);
		return NULL;
	}

	if ( ( buildBrush->contents & CONTENTS_AREAPORTAL ) && num_entities != 1 && !inModel ) {
		_printf ("Entity %i, Brush %i: areaportals only allowed in world\n",  num_entities - 1, entitySourceBrushes);
		return NULL;
	}

	AddBrushBevels ();

	// keep it
	b = CopyBrush( buildBrush );
	b->entitynum = num_entities-1;
	b->brushnum = entitySourceBrushes;
	b->original = b;
	if ( mapent == &entities[0] && !inModel ) b->listOrder = ++listOrder;
	b->next = mapent->brushes;
	mapent->brushes = b;
	return b;
}

//======================================================================

/*
==================
textureAxisFromPlane
==================
*/
vec3_t	baseaxis[18] =
{
{0,0,1}, {1,0,0}, {0,-1,0},			// floor
{0,0,-1}, {1,0,0}, {0,-1,0},		// ceiling
{1,0,0}, {0,1,0}, {0,0,-1},			// west wall
{-1,0,0}, {0,1,0}, {0,0,-1},		// east wall
{0,1,0}, {1,0,0}, {0,0,-1},			// south wall
{0,-1,0}, {1,0,0}, {0,0,-1}			// north wall
};

void TextureAxisFromPlane(plane_t *pln, vec3_t xv, vec3_t yv)
{
	int		bestaxis;
	vec_t	dot,best;
	int		i;
	
	best = 0;
	bestaxis = 0;
	
	for (i=0 ; i<6 ; i++)
	{
		dot = DotProduct (pln->normal, baseaxis[i*3]);
		if (dot > best)
		{
			best = dot;
			bestaxis = i;
		}
	}
	
	VectorCopy (baseaxis[bestaxis*3+1], xv);
	VectorCopy (baseaxis[bestaxis*3+2], yv);
}



/*
=================
QuakeTextureVecs

Creates world-to-texture mapping vecs for crappy quake plane arrangements
=================
*/
void QuakeTextureVecs( 	plane_t *plane, vec_t shift[2], vec_t rotate, vec_t scale[2],
					  vec_t mappingVecs[2][4] ) {
 
	vec3_t	vecs[2];
	int		sv, tv;
	vec_t	sinv, cosv;
	vec_t	ns, nt;
	int		i, j;

	TextureAxisFromPlane(plane, vecs[0], vecs[1]);

	if (!scale[0])
		scale[0] = 1;
	if (!scale[1])
		scale[1] = 1;

	// rotate axis
	if (rotate == 0)
		{ sinv = 0 ; cosv = 1; }
	else if (rotate == 90)
		{ sinv = 1 ; cosv = 0; }
	else if (rotate == 180)
		{ sinv = 0 ; cosv = -1; }
	else if (rotate == 270)
		{ sinv = -1 ; cosv = 0; }
	else
	{	
		double	a = rotate / 180 * (double)(float)Q_PI;	// EA: pi is a float; the sine sees the unrounded angle, the cosine the stored one

		sinv = sin( a );
		cosv = cos( (float)a );
	}

	if (vecs[0][0])
		sv = 0;
	else if (vecs[0][1])
		sv = 1;
	else
		sv = 2;
				
	if (vecs[1][0])
		tv = 0;
	else if (vecs[1][1])
		tv = 1;
	else
		tv = 2;
					
	for (i=0 ; i<2 ; i++) {
		ns = cosv * vecs[i][sv] - sinv * vecs[i][tv];
		nt = sinv * vecs[i][sv] +  cosv * vecs[i][tv];
		vecs[i][sv] = ns;
		vecs[i][tv] = nt;
	}

	for (i=0 ; i<2 ; i++)
		for (j=0 ; j<3 ; j++)
			mappingVecs[i][j] = vecs[i][j] / scale[i];

	mappingVecs[0][3] = shift[0];
	mappingVecs[1][3] = shift[1];
}

//======================================================================

/* +surfaceparm x, -surfaceparm x, surfaceDensity n, subdivisions n, surfaceColor r g b; others are skipped */
void ParseFaceWords( const shaderInfo_t *si, faceWords_t *w ) {
	memset( w, 0, sizeof(*w) ); w->surfaceFlags = si->surfaceFlags; w->contents = si->contents;
	while ( TokenAvailable() ) {
		GetToken( qfalse );
		if ( !strcmp( token, ")" ) ) { UnGetToken(); break; }
		if ( !Q_stricmp( token, "+surfaceparm" ) || !Q_stricmp( token, "-surfaceparm" ) ) { qboolean add = token[0] == '+'; GetToken( qfalse ); if ( !ApplySurfaceParm( token, add, &w->surfaceFlags, &w->contents ) ) _printf( "line %i: unknown surfaceparm %s\n", scriptline, token ); }
		else if ( !Q_stricmp( token, "surfaceDensity" ) ) { GetToken( qfalse ); w->density = atof( token ); if ( w->density < 1 ) w->density = 0; }
		else if ( !Q_stricmp( token, "subdivisions" ) ) { GetToken( qfalse ); w->subdivisions = atof( token ); if ( w->subdivisions < 0 ) w->subdivisions = 0; }
		else if ( !Q_stricmp( token, "surfaceColor" ) ) { GetToken( qfalse ); GetToken( qfalse ); GetToken( qfalse ); }
		else if ( TokenAvailable() ) GetToken( qfalse );
	}
}

/*
=================
ParseRawBrush

Just parses the sides into buildBrush->sides[], nothing else.
no validation, back plane removal, etc.
=================
*/
void	ParseRawBrush( void ) {
	side_t		*side;
	vec3_t		planepts[3];
	int			i, planenum;
	vec_t		shift[2], rotate, scale[2];
	char		shader[MAXTOKEN+16];
	faceWords_t	words;

	buildBrush->numsides = 0;
	buildBrush->detail = qfalse;
	do
	{
		if (!GetToken (qtrue))
			break;
		if (!strcmp (token, "}") )
			break;
		UnGetToken();
		if ( buildBrush->numsides == MAX_BUILD_SIDES ) {
			Error( "MAX_BUILD_SIDES" );
		}
		side = &buildBrush->sides[ buildBrush->numsides ];
		memset( side, 0, sizeof( *side ) );
		buildBrush->numsides++;

		for ( i = 0 ; i < 3 ; i++ ) Parse1DMatrix( 3, planepts[i] );

		GetToken (qfalse);
		sprintf( shader, "textures/%s", token );
		if ( strlen( shader ) >= MAX_QPATH ) Error( "line %i: texture name too long", scriptline );
		side->shaderInfo = ShaderInfoForShader( shader );

		GetToken (qfalse); shift[0] = atof(token);
		GetToken (qfalse); shift[1] = atof(token);
		GetToken (qfalse); rotate = atof(token);
		GetToken (qfalse); scale[0] = atof(token);
		GetToken (qfalse); scale[1] = atof(token);
		// contents, flags and value: not used
		for ( i = 0 ; i < 3 ; i++ ) GetToken( qfalse );

		ParseFaceWords( side->shaderInfo, &words );
		side->surfaceFlags = words.surfaceFlags; side->contents = words.contents; side->density = words.density;

		planenum = MapPlaneFromPoints (planepts[0], planepts[1], planepts[2]);
		side->planenum = planenum;
		if ( planenum >= 0 ) QuakeTextureVecs( &mapplanes[planenum], shift, rotate, scale, side->vecs );
	} while (1);
}

/*
=================
RemoveDuplicateBrushPlanes

Returns false if the brush has a mirrored set of planes,
meaning it encloses no volume.
Also removes planes without any normal
=================
*/
qboolean RemoveDuplicateBrushPlanes( bspbrush_t * b ) {
	int			i, j, k;
	side_t		*sides;

	sides = b->sides;

	for ( i = 0 ; i < b->numsides ; i++ ) {

		// check for a degenerate plane
		if ( sides[i].planenum == -1) {
			_printf ("Entity %i, Brush %i: degenerate plane\n"
				, b->entitynum, b->brushnum);
			// remove it
			for ( k = i + 1 ; k < b->numsides ; k++ ) {
				sides[k-1] = sides[k];
			}
			b->numsides--;
			i--;
			continue;
		}

		// check for duplication and mirroring
		for ( j = 0 ; j < i ; j++ ) {
			if ( sides[i].planenum == sides[j].planenum ) {
				_printf ("Entity %i, Brush %i: duplicate plane\n"
					, b->entitynum, b->brushnum);
				// remove the second duplicate
				for ( k = i + 1 ; k < b->numsides ; k++ ) {
					sides[k-1] = sides[k];
				}
				b->numsides--;
				i--;
				break;
			}

			if ( sides[i].planenum == (sides[j].planenum ^ 1) ) {
				// mirror plane, brush is invalid
				_printf ("Entity %i, Brush %i: mirrored plane\n"
					, b->entitynum, b->brushnum);
				return qfalse;
			}
		}
	}
	return qtrue;
}


/*
=================
ParseBrush
=================
*/
void ParseBrush (void) {
	ParseRawBrush();

	buildBrush->portalareas[0] = -1;
	buildBrush->portalareas[1] = -1;
	buildBrush->entitynum = num_entities-1;
	buildBrush->brushnum = entitySourceBrushes;

	// if there are mirrored planes, the entire brush is invalid
	if ( !RemoveDuplicateBrushPlanes( buildBrush ) || !buildBrush->numsides ) {
		return;
	}
	SetBrushContents( buildBrush );
	FinishBrush( );
}

/*
================
MoveBrushesToWorld

Takes all of the brushes from the current entity and
adds them to the world's brush list.

Used by func_group
================
*/
void MoveBrushesToWorld (entity_t *mapent) {
	bspbrush_t	*b, *next;
	parseMesh_t	*pm;

	// move brushes
	for ( b = mapent->brushes ; b ; b = next ) {
		next = b->next;

		b->listOrder = ++listOrder;
		b->next = entities[0].brushes;
		entities[0].brushes = b;
	}
	mapent->brushes = NULL;

	// move patches
	if ( mapent->patches ) {

		for ( pm = mapent->patches ; pm->next ; pm = pm->next ) {
		}

		pm->next = entities[0].patches;
		entities[0].patches = mapent->patches;

		mapent->patches = NULL;
	}
}


/*
================
AdjustBrushesForOrigin
================
*/
void AdjustBrushesForOrigin( entity_t *ent ) {
	bspbrush_t	*b;
	int			i;
	side_t		*s;
	vec_t		newdist;
	parseMesh_t	*p;

	for ( b = ent->brushes ; b ; b = b->next ) {
		for (i=0 ; i<b->numsides ; i++) {
			s = &b->sides[i];
			newdist = mapplanes[s->planenum].dist -
				DotProduct (mapplanes[s->planenum].normal, ent->origin);
			s->planenum = FindFloatPlane (mapplanes[s->planenum].normal, newdist);
		}
		windBevels = qtrue; CreateBrushWindings(b); windBevels = qfalse;	// EA: the box sides have outlines now, mostly empty ones
	}

	for ( p = ent->patches ; p ; p = p->next ) {
		for ( i = 0 ; i < p->mesh.width*p->mesh.height ; i++ ) {
			VectorSubtract( p->mesh.verts[i].xyz, ent->origin, p->mesh.verts[i].xyz );
		}
	}

}

/* A brush entity without an origin gets the middle of its brushes. */
static void CenterEntity( entity_t *e ) {
	const char *c = ValueForKey( e, "classname" ); vec3_t mins, maxs, o; bspbrush_t *b; char s[64];
	if ( e == entities || ( !e->brushes && !e->patches ) || ValueForKey( e, "origin" )[0] || !strcmp( c, "func_group" ) || !strcmp( c, "detail" ) || !strcmp( c, "group_info" ) || !strcmp( c, "vis_leafgroup" ) ) return;
	ClearBounds( mins, maxs ); for ( b = e->brushes ; b ; b = b->next ) { AddPointToBounds( b->mins, mins, maxs ); AddPointToBounds( b->maxs, mins, maxs ); }
	if ( !e->brushes ) { VectorClear( mins ); VectorClear( maxs ); }
	VectorAdd( mins, maxs, o ); VectorScale( o, 0.5, o ); sprintf( s, "%i %i %i", (int)o[0], (int)o[1], (int)o[2] ); SetKeyValue( e, "origin", s );
}

/*
================
ParseMapEntity
================
*/
qboolean	ParseMapEntity (void) {
	epair_t		*e;
	const char	*c;

	if (!GetToken (qtrue))
		return qfalse;
	if (strcmp (token, "{") )
		Error ("ParseEntity: { not found, found %s on line %d", token, scriptline);
	if (num_entities == MAX_MAP_ENTITIES)
		Error ("num_entities == MAX_MAP_ENTITIES");

	entitySourceBrushes = 0;
	mapent = &entities[num_entities];
	num_entities++;
	memset (mapent, 0, sizeof(*mapent));

	do
	{
		if (!GetToken (qtrue))
			Error ("ParseEntity: EOF without closing brace");
		if (!strcmp (token, "}") )
			break;

		if (!strcmp (token, "{") ) {
			// parse a brush or patch
			if (!GetToken (qtrue))
				break;
			if ( !strcmp( token, "patchDef2" ) ) {
				numMapPatches++;
				ParsePatch();
			} else if ( !strcmp( token, "terrainDef" ) ) {
				ParseTerrain();
			} else if ( !strcmp( token, "brushDef" ) ) {
				Error( "line %i: brushDef brushes are not supported", scriptline );
			} else {
				UnGetToken();
				ParseBrush();
			}
			entitySourceBrushes++;
		}
		else
		{
			// parse a key / value pair
			e = ParseEpair ();
			e->next = mapent->epairs;
			mapent->epairs = e;
		}
	} while (1);

	if ( inModel ) return qtrue;

	CenterEntity( mapent );
	GetVectorForKey (mapent, "origin", mapent->origin);

	// offset all of the planes for all the brushes in the entity
	if (mapent->origin[0] || mapent->origin[1] || mapent->origin[2]) {
		AdjustBrushesForOrigin( mapent );
	}

	c = ValueForKey (mapent, "classname");
	// group_info entities are just for editor grouping
	if (!strcmp("group_info", c)) {
		num_entities--;
		return qtrue;
	}
	// what two groups of leafs may not see of each other: shapes the tree, is not in the bsp
	if ( num_entities > 1 && !strcmp( "vis_leafgroup", c ) ) {
		if ( numVisGroups == MAX_VIS_GROUPS ) Error( "MAX_VIS_GROUPS" );
		{ bspbrush_t *b; for ( b = mapent->brushes ; b ; b = b->next ) b->listOrder = ++listOrder; }	// for the faces they are part of the world
		visGroups[numVisGroups++] = *mapent;
		num_entities--;
		return qtrue;
	}
	// toss all brushes into the world entity
	if ( num_entities > 1 && ( !strcmp ("func_group", c) || !strcmp( "detail", c ) ) ) {
		if ( c[0] == 'd' ) { bspbrush_t *b; int i; for ( b = mapent->brushes ; b ; b = b->next ) { b->detail = qtrue; b->contents |= CONTENTS_DETAIL; for ( i = 0 ; i < b->numsides ; i++ ) b->sides[i].contents |= CONTENTS_DETAIL; } }
		MoveBrushesToWorld (mapent);
		num_entities--;
	}
	return qtrue;
}

//===================================================================

/*
================
LoadMapFile
================
*/
void LoadMapFile (char *filename) {
	bspbrush_t	*b;

	_printf ("Loading map file %s\n", filename);
	LoadScriptFile (filename);
	num_entities = 0;
	c_detail = 0;

	// allocate a very large temporary brush for building
	// the brushes as they are loaded
	buildBrush = AllocBrush( MAX_BUILD_SIDES );

	while (ParseMapEntity ())
	{
	}
	if ( !num_entities ) Error( "%s has no entities", filename );
	TakeStaticModels();

	ClearBounds (map_mins, map_maxs);
	for ( b = entities[0].brushes ; b ; b=b->next ) {
		AddPointToBounds( b->mins, map_mins, map_maxs );
		AddPointToBounds( b->maxs, map_mins, map_maxs );
	}
	qprintf ("%5i total world brushes\n%5i detail brushes\n%5i patches\n%5i boxbevels\n%5i entities\n%5i planes\n%5i areaportals\n",
		CountBrushList( entities[0].brushes ), c_detail, numMapPatches, c_boxbevels, num_entities, nummapplanes, c_areaportals );
}
