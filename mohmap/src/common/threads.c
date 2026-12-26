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
/* threads.c -- work shared among threads. One thread by default, so that results never depend on timing. */
#include "cmdlib.h"
#include "threads.h"
#include <pthread.h>
int numthreads = 1; qboolean threaded; static int dispatch, workcount, oldf; static qboolean pacifier; static pthread_mutex_t lock; static qboolean ready;
void ThreadSetDefault( void ) { if ( numthreads < 1 ) numthreads = 1; }
void ThreadLock( void ) { if ( threaded ) pthread_mutex_lock( &lock ); }
void ThreadUnlock( void ) { if ( threaded ) pthread_mutex_unlock( &lock ); }
int GetThreadWork( void ) { int r, f; ThreadLock(); if ( dispatch == workcount ) { ThreadUnlock(); return -1; } f = (int)( 10.0 * dispatch / workcount ); if ( f != oldf ) { oldf = f; if ( pacifier ) { _printf( "%i...", f ); fflush( stdout ); } } r = dispatch++; ThreadUnlock(); return r; }
static void (*workfunction)( int );
static void ThreadWorkerFunction( int n ) { int w; (void)n; while ( ( w = GetThreadWork() ) != -1 ) workfunction( w ); }
static void (*threadfunc)( int );
/* EA's sums are made with 53 bits. On Windows we use the x87 for that, which may be set to 64. The library's
 * _controlfp does not do it in 64-bit programs. */
void SetPrecision( void ) {
#ifdef _WIN32
	unsigned short cw; __asm__ __volatile__( "fnstcw %0" : "=m" (cw) ); cw = ( cw & ~0x300 ) | 0x200; __asm__ __volatile__( "fldcw %0" : : "m" (cw) );
#endif
}
static void *Enter( void *p ) { SetPrecision(); threadfunc( (int)(size_t)p ); return NULL; }
/* WebAssembly has 4 GB for everything, and full visibility starts 64 workers. So stacks are smaller there (EA's maps need up to
 * 1 MB, for full visibility) and are kept: once freed, other data would settle in them and the next ones not fit any more.
 * The compiled code relies on stacks at multiples of 16, and malloc promises only 8 there. */
#ifdef __EMSCRIPTEN__
#define STACK	( 16 << 20 )
static void SetStack( pthread_attr_t *a, int i ) { static void *stacks[64]; if ( !stacks[i] && !( stacks[i] = aligned_alloc( 16, STACK ) ) ) Error( "No memory for the stack of thread %i", i ); pthread_attr_setstack( a, stacks[i], STACK ); }
#else
static void SetStack( pthread_attr_t *a, int i ) { (void)i; pthread_attr_setstacksize( a, 64 << 20 ); }
#endif
void RunThreadsOn( int cnt, qboolean show, void (*func)( int ) ) {
	pthread_t t[64]; pthread_attr_t a; int i; double s = I_FloatTime();
	dispatch = 0; workcount = cnt; oldf = -1; pacifier = show; if ( numthreads > 64 ) numthreads = 64;
	if ( numthreads == 1 ) func( 0 ); else {
		if ( !ready ) { pthread_mutexattr_t m; pthread_mutexattr_init( &m ); pthread_mutexattr_settype( &m, PTHREAD_MUTEX_RECURSIVE ); pthread_mutex_init( &lock, &m ); ready = qtrue; }
		threaded = qtrue; threadfunc = func; pthread_attr_init( &a );
		for ( i = 0 ; i < numthreads ; i++ ) { SetStack( &a, i ); if ( pthread_create( &t[i], &a, Enter, (void *)(size_t)i ) ) Error( "pthread_create failed" ); }
		for ( i = 0 ; i < numthreads ; i++ ) pthread_join( t[i], NULL ); threaded = qfalse; }
	if ( pacifier ) _printf( " (%i)\n", (int)( I_FloatTime() - s ) );
}
void RunThreadsOnIndividual( int cnt, qboolean show, void (*func)( int ) ) { workfunction = func; RunThreadsOn( cnt, show, ThreadWorkerFunction ); }
