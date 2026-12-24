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
/* gamefs.h -- the game's files: loose ones in main/ first, then .pk3 archives, the last one by name winning. */
#ifndef __GAMEFS__
#define __GAMEFS__
#include "cmdlib.h"
void	FS_Init( const char *gamedir );
void FS_AddStock( const char *dir );						/* folder that holds main/ */
int		FS_ReadFile( const char *name, void **buffer );		/* length, or -1; ends with an extra 0; free() it */
qboolean FS_Exists( const char *name );
int		FS_ListFiles( const char *dir, const char *ext, char ***list );	/* names below dir/, one level, no doubles */
#endif
