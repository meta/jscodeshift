/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

const fs = require('graceful-fs');
const tmp = require('tmp');
const Runner = require('../Runner');
const testUtils = require('../../utils/testUtils');

const createTransformWith = testUtils.createTransformWith;

describe('Runner', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports non-existent directory when fs.readdir fails with ENOENT', async () => {
    const dir = tmp.dirSync({unsafeCleanup: true});
    const transform = createTransformWith('return fileInfo.source;');
    const stdoutChunks = [];

    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(chunk => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    const enoent = Object.assign(new Error('ENOENT: no such file or directory'), {
      code: 'ENOENT',
    });
    jest.spyOn(fs, 'readdir').mockImplementation((target, cb) => {
      cb(enoent);
    });

    try {
      const result = await Runner.run(transform, [dir.name], {silent: true});
      expect(result).toMatchObject({
        error: 0,
        ok: 0,
        nochange: 0,
        skip: 0,
      });
      expect(stdoutChunks.join('')).toContain(
        'Skipping path "' + dir.name + '" which does not exist.\n'
      );
    } finally {
      dir.removeCallback();
    }
  });

  it('includes err.message when fs.readdir fails with non-ENOENT error', async () => {
    const dir = tmp.dirSync({unsafeCleanup: true});
    const transform = createTransformWith('return fileInfo.source;');
    const stdoutChunks = [];

    jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(chunk => {
        stdoutChunks.push(String(chunk));
        return true;
      });

    const eacces = Object.assign(
      new Error('EACCES: permission denied, scandir \'' + dir.name + '\''),
      {code: 'EACCES'}
    );
    jest.spyOn(fs, 'readdir').mockImplementation((target, cb) => {
      cb(eacces);
    });

    try {
      const result = await Runner.run(transform, [dir.name], {silent: true});
      expect(result).toMatchObject({
        error: 0,
        ok: 0,
        nochange: 0,
        skip: 0,
      });
      const output = stdoutChunks.join('');
      expect(output).toContain(
        'Skipping path "' + dir.name + '": ' + eacces.message + '\n'
      );
      expect(output).not.toContain('which does not exist');
    } finally {
      dir.removeCallback();
    }
  });
});
