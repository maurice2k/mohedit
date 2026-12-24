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
#ifndef __SHADERS_H__
#define __SHADERS_H__
typedef struct shaderInfo_s {
	char		shader[MAX_QPATH];			// as written where it was defined, without extension
	char		key[MAX_QPATH];				// lower case
	int			surfaceFlags;
	int			contents;
	char		editorimage[MAX_QPATH];
	char		fenceMask[MAX_QPATH];		// goes into the bsp
	int			surfaceLight;				// q3map_surfacelight
	qboolean	twoSided;					// cull none, twosided or disable
	qboolean	defined;					// there is a definition in scripts/
	int			width, height;				// of the image, 0 until asked for
	struct shaderInfo_s	*hashNext;
} shaderInfo_t;

void			LoadShaderInfo( void );
shaderInfo_t	*ShaderInfoForShader( const char *shader );
void			ImageSizeForShader( shaderInfo_t *si, int *width, int *height );	// 64 x 64 without an image
qboolean		ApplySurfaceParm( const char *name, qboolean add, int *surfaceFlags, int *contents );
#endif
