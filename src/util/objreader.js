class ObjReader {

    /**
     * Carrega um arquivo OBJ e, opcionalmente, seu arquivo MTL de materiais.
     * Aceita (url, mtlUrl) ou um objeto ({ obj, mtl }).
     *
     * @param {string|{obj: string, mtl?: string}} urlOrConfig
     * @param {string|null} [mtlUrl=null]
     */
    static async loadOBJ(urlOrConfig, mtlUrl = null) {
        const objUrl = typeof urlOrConfig === "string" ? urlOrConfig : urlOrConfig?.obj;
        const resolvedMtlUrl = mtlUrl ?? (typeof urlOrConfig === "object" ? urlOrConfig?.mtl : null);

        if (!objUrl) {
            throw new Error("ObjReader.loadOBJ: URL do arquivo OBJ não informada.");
        }

        const objPromise = fetch(objUrl).then(async (response) => {
            if (!response.ok) {
                throw new Error(`Erro ao carregar OBJ (${objUrl}): ${response.status}`);
            }
            return response.text();
        });

        const mtlPromise = resolvedMtlUrl
            ? ObjReader.loadMTL(resolvedMtlUrl)
            : Promise.resolve(null);

        const [source, materials] = await Promise.all([objPromise, mtlPromise]);

        return ObjReader.parseOBJ(source, materials);
    }

    /**
     * Carrega e faz parse de um arquivo .mtl (Wavefront Material Template Library).
     * @param {string} url
     * @returns {Promise<Object<string, { color: number[], emissive: number[], emissiveIntensity: number }>>}
     */
    static async loadMTL(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Erro ao carregar MTL (${url}): ${response.status}`);
        }
        const source = await response.text();
        return ObjReader.parseMTL(source);
    }

    /**
     * Faz parse de texto .mtl extraindo materiais (newmtl, Kd, d/Tr, Ke).
     * @param {string} source
     */
    static parseMTL(source) {
        const materials = {};
        let current = null;

        const lines = source.split('\n');
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;

            const parts = line.split(/\s+/);
            const type = parts[0];

            if (type === 'newmtl') {
                const name = parts.slice(1).join(' ');
                current = {
                    color: [1.0, 1.0, 1.0, 1.0],
                    emissive: [0.0, 0.0, 0.0],
                    emissiveIntensity: 0.0
                };
                materials[name] = current;
            } else if (!current) {
                continue;
            } else if (type === 'Kd' && parts.length >= 4) {
                current.color[0] = parseFloat(parts[1]);
                current.color[1] = parseFloat(parts[2]);
                current.color[2] = parseFloat(parts[3]);
            } else if (type === 'd' && parts.length >= 2) {
                current.color[3] = parseFloat(parts[1]);
            } else if (type === 'Tr' && parts.length >= 2) {
                current.color[3] = 1.0 - parseFloat(parts[1]);
            } else if (type === 'Ke' && parts.length >= 4) {
                const er = parseFloat(parts[1]);
                const eg = parseFloat(parts[2]);
                const eb = parseFloat(parts[3]);
                current.emissive = [er, eg, eb];
                current.emissiveIntensity = (er > 0 || eg > 0 || eb > 0) ? 1.0 : 0.0;
            }
        }

        return materials;
    }

    /**
     * Faz parse de um arquivo OBJ, agrupando faces por material (usemtl) quando
     * materiais MTL são fornecidos e calculando normais suavizadas automaticamente
     * caso o OBJ não possua normais (vn).
     *
     * @param {string} source
     * @param {Object|null} [materials=null]
     */
    static parseOBJ(source, materials = null) {
        const positions = [];
        const texCoords = [];
        const normals = [];

        const finalPositions = [];
        const finalTexCoords = [];
        const finalNormals = [];
        const needsNormal = [];

        const vertexMap = new Map();
        const materialBuckets = new Map();
        let currentMaterial = "__default__";
        let hasMissingNormals = false;

        const lines = source.split('\n');

        function resolveIndex(index, array) {
            const value = parseInt(index, 10);
            // Índices OBJ começam em 1; negativos são relativos ao final do array.
            return value < 0 ? array.length + value : value - 1;
        }

        function getBucket(matName) {
            let bucket = materialBuckets.get(matName);
            if (!bucket) {
                bucket = [];
                materialBuckets.set(matName, bucket);
            }
            return bucket;
        }

        function getVertex(reference, matName) {
            const key = materials ? `${matName}|${reference}` : reference;
            if (vertexMap.has(key)) {
                return vertexMap.get(key);
            }

            const [v, vt, vn] = reference.split('/');

            const positionIndex = resolveIndex(v, positions);
            const texCoordIndex = vt ? resolveIndex(vt, texCoords) : null;
            const normalIndex = vn ? resolveIndex(vn, normals) : null;

            const vertexIndex = finalPositions.length / 3;

            // Posição
            const pos = positions[positionIndex];
            finalPositions.push(pos[0], pos[1], pos[2]);

            // Coordenada UV
            if (texCoordIndex !== null && texCoords[texCoordIndex]) {
                const uv = texCoords[texCoordIndex];
                finalTexCoords.push(uv[0], uv[1] ?? 0);
            } else {
                finalTexCoords.push(0, 0);
            }

            // Normal
            if (normalIndex !== null && normals[normalIndex]) {
                const n = normals[normalIndex];
                finalNormals.push(n[0], n[1], n[2]);
                needsNormal.push(false);
            } else {
                finalNormals.push(0, 0, 0);
                needsNormal.push(true);
                hasMissingNormals = true;
            }

            vertexMap.set(key, vertexIndex);
            return vertexIndex;
        }

        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;

            const parts = line.split(/\s+/);
            const type = parts[0];

            if (type === 'v') {
                positions.push([
                    parseFloat(parts[1]),
                    parseFloat(parts[2]),
                    parseFloat(parts[3])
                ]);
            } else if (type === 'vt') {
                texCoords.push([
                    parseFloat(parts[1]),
                    parseFloat(parts[2])
                ]);
            } else if (type === 'vn') {
                normals.push([
                    parseFloat(parts[1]),
                    parseFloat(parts[2]),
                    parseFloat(parts[3])
                ]);
            } else if (type === 'usemtl') {
                currentMaterial = parts.slice(1).join(' ') || "__default__";
            } else if (type === 'f') {
                const matKey = materials ? currentMaterial : "__default__";
                const bucket = getBucket(matKey);
                const face = [];
                for (let i = 1; i < parts.length; i++) {
                    face.push(getVertex(parts[i], matKey));
                }

                // Triangulação em leque
                for (let i = 1; i < face.length - 1; i++) {
                    bucket.push(face[0], face[i], face[i + 1]);
                }
            }
        }

        // Consolida índices agrupados por material (draw calls contíguos)
        const flatIndices = [];
        const groups = materials ? [] : null;

        for (const [matName, bucket] of materialBuckets.entries()) {
            if (bucket.length === 0) continue;
            const first = flatIndices.length;
            for (let i = 0; i < bucket.length; i++) {
                flatIndices.push(bucket[i]);
            }
            if (groups) {
                const mat = materials[matName];
                groups.push({
                    material: matName,
                    color: mat ? [...mat.color] : [1.0, 1.0, 1.0, 1.0],
                    emissive: mat ? [...mat.emissive] : [0.0, 0.0, 0.0],
                    emissiveIntensity: mat ? mat.emissiveIntensity : 0.0,
                    first,
                    count: bucket.length
                });
            }
        }

        // Geração automática de normais suavizadas (ponderadas por área) para vértices sem 'vn'
        if (hasMissingNormals) {
            for (let i = 0; i < flatIndices.length; i += 3) {
                const i0 = flatIndices[i];
                const i1 = flatIndices[i + 1];
                const i2 = flatIndices[i + 2];

                const p0x = finalPositions[i0 * 3],     p0y = finalPositions[i0 * 3 + 1], p0z = finalPositions[i0 * 3 + 2];
                const p1x = finalPositions[i1 * 3],     p1y = finalPositions[i1 * 3 + 1], p1z = finalPositions[i1 * 3 + 2];
                const p2x = finalPositions[i2 * 3],     p2y = finalPositions[i2 * 3 + 1], p2z = finalPositions[i2 * 3 + 2];

                const e1x = p1x - p0x, e1y = p1y - p0y, e1z = p1z - p0z;
                const e2x = p2x - p0x, e2y = p2y - p0y, e2z = p2z - p0z;

                // Produto vetorial (e1 x e2)
                const nx = e1y * e2z - e1z * e2y;
                const ny = e1z * e2x - e1x * e2z;
                const nz = e1x * e2y - e1y * e2x;

                if (needsNormal[i0]) {
                    finalNormals[i0 * 3]     += nx;
                    finalNormals[i0 * 3 + 1] += ny;
                    finalNormals[i0 * 3 + 2] += nz;
                }
                if (needsNormal[i1]) {
                    finalNormals[i1 * 3]     += nx;
                    finalNormals[i1 * 3 + 1] += ny;
                    finalNormals[i1 * 3 + 2] += nz;
                }
                if (needsNormal[i2]) {
                    finalNormals[i2 * 3]     += nx;
                    finalNormals[i2 * 3 + 1] += ny;
                    finalNormals[i2 * 3 + 2] += nz;
                }
            }

            // Normaliza todos os vetores gerados (fallback [0, 1, 0] para triângulos degenerados)
            const vertexTotal = finalPositions.length / 3;
            for (let v = 0; v < vertexTotal; v++) {
                if (!needsNormal[v]) continue;
                const idx = v * 3;
                const nx = finalNormals[idx];
                const ny = finalNormals[idx + 1];
                const nz = finalNormals[idx + 2];
                const len = Math.hypot(nx, ny, nz);
                if (len > 1e-8) {
                    finalNormals[idx]     = nx / len;
                    finalNormals[idx + 1] = ny / len;
                    finalNormals[idx + 2] = nz / len;
                } else {
                    finalNormals[idx]     = 0;
                    finalNormals[idx + 1] = 1;
                    finalNormals[idx + 2] = 0;
                }
            }
        }

        return {
            positions: new Float32Array(finalPositions),
            texCoords: new Float32Array(finalTexCoords),
            normals: new Float32Array(finalNormals),
            indices: new Uint32Array(flatIndices), // Suporta mais de 65.535 vértices
            groups,
            materials
        };
    }
}

