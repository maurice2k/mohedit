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
/* surfstage.h -- what the tree stage (src/bsp) asks of the surface stage (src/surf). bsp/surfstub.c holds weak
 * stand-ins, so either side builds alone. */
#ifndef __SURFSTAGE__
#define __SURFSTAGE__
#include "qbsp.h"
void	ParsePatch( void );						/* after "patchDef2"; adds to mapent->patches */
void	ParseTerrain( void );					/* after "terrainDef" */
void	SurfBeforeWorld( void );				/* before the world's brushes are written: terrain claims its shaders here */
void	SurfModel( entity_t *e, tree_t *tree );	/* sides have their visibleHull; make and write surfaces, fill node->drawSurfReferences etc. */
void	SurfAfterModels( void );				/* after the last model, before the file is written */
qboolean SurfOption( int argc, char **argv, int *i );	/* takes a command line option, or returns qfalse */
/* Terrain textures: call EmitTerrainShader for every patch, in patch order, in SurfBeforeWorld; it gives the number for
 * the patch record. Fill node->terra / node->statics of the leafs in SurfModel; the stand-in for the next one writes them. */
void	EmitLeafExtras( const node_t *node, dleaf_t *leaf );	/* terrain and static model lists of a leaf */
#endif
