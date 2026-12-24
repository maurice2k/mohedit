# make            this computer          make win   Windows, with clang and mingw-w64
# EA's compiler was built for the x87: sums are done in double and rounded when stored. The flags below keep that.
CC ?= cc
CFLAGS = -O2 -g -std=gnu99 -ffp-contract=off -ffp-eval-method=double -fno-strict-aliasing -fcommon -w -Isrc/common -Isrc/bsp -Isrc/surf -Isrc/jpeg
SRC = src/main.c $(wildcard src/common/*.c) $(wildcard src/bsp/*.c) $(wildcard src/surf/*.c) $(wildcard src/vis/*.c) $(wildcard src/light/*.c) $(wildcard src/jpeg/*.c)
OBJ = $(SRC:src/%.c=build/%.o)
HDRS = $(wildcard src/*/*.h)
mohmap: $(OBJ)
	$(CC) -o $@ $(OBJ) -lm -lpthread
build/%.o: src/%.c $(HDRS)
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -c -o $@ $<
# clang keeps sums in double without the slow x87; gcc only links, with the libraries of mingw-w64.
MINGW ?= x86_64-w64-mingw32
SYSROOT ?= $(shell $(MINGW)-gcc -print-sysroot)/$(MINGW)
WOBJ = $(SRC:src/%.c=build/win/%.o)
build/win/%.o: src/%.c $(HDRS)
	@mkdir -p $(dir $@)
	clang --target=x86_64-w64-windows-gnu -isystem $(SYSROOT)/include $(filter-out -g,$(CFLAGS)) -c -o $@ $<
mohmap.exe: $(WOBJ)
	$(MINGW)-gcc -static -s -o $@ $(WOBJ) -lm -lpthread
win: mohmap.exe
# WebAssembly for Node: two files in wasm/, run with "node wasm/mohmap.mjs ...". "make wasm" builds in a container that
# sees only this folder and has no network, "make wasm-emcc" with an emcc that is installed.
EMSDK = emscripten/emsdk:7.0.5@sha256:b65cf3fb6a6737d45401458342164e1e5a1f20b5917bc4dc6c445bae6a0f10c1
DOCKER ?= docker
EMCC ?= emcc
WASMOPT ?= -O3
# Threads are Node's workers. main() runs in one too, so that the first thread is free to start the others and to read
# and write files for all. Memory starts with room for all fixed tables (taken only where used) and grows.
WASMLD = -pthread -sNODERAWFS=1 -sPROXY_TO_PTHREAD=1 -sEXIT_RUNTIME=1 -sENVIRONMENT=node -sMIN_NODE_VERSION=240000 \
	-sSTACK_SIZE=64MB -sSTACK_OVERFLOW_CHECK=2 -sINITIAL_MEMORY=704MB -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -Wno-pthreads-mem-growth \
	-sGROWABLE_ARRAYBUFFERS=1 --extern-pre-js src/wasm/head.js --pre-js src/wasm/memory.js --extern-post-js src/wasm/start.js
EOBJ = $(SRC:src/%.c=build/wasm/%.o)
build/wasm/%.o: src/%.c $(HDRS)
	@mkdir -p $(dir $@)
	$(EMCC) $(filter-out -g -O2,$(CFLAGS)) $(WASMOPT) -pthread -c -o $@ $<
wasm/mohmap.mjs: $(EOBJ) $(wildcard src/wasm/*.js) Makefile
	@mkdir -p wasm
	$(EMCC) $(WASMOPT) $(WASMLD) -o $@ $(EOBJ) -lm
wasm-emcc: wasm/mohmap.mjs
wasm:
	$(DOCKER) run --rm --network none -u $$(id -u):$$(id -g) -v "$(CURDIR)":/src -w /src $(EMSDK) make -j6 wasm-emcc
clean:
	rm -rf build mohmap mohmap.exe wasm
.PHONY: win wasm wasm-emcc clean
