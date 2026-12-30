
/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/*global jest, jasmine, xdescribe, it, expect, beforeEach*/
/*eslint camelcase: 0, no-unused-vars: 0*/

jest.autoMockOff();

// Increase default timeout (5000ms) for Travis
jest.setTimeout(600000); // 10 minutes

const child_process = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const testUtils = require('../../utils/testUtils');

const createTransformWith = testUtils.createTransformWith;
const createTempFileWith = testUtils.createTempFileWith;

function readFile(path) {
  return fs.readFileSync(path).toString();
}

function run(args, stdin, cwd) {
  return new Promise(resolve => {
    const jscodeshift = child_process.spawn(
      path.join(__dirname, '../jscodeshift.sh'),
      args,
      {
        cwd,
      }
    );
    let stdout = '';
    let stderr = '';
    jscodeshift.stdout.on('data', data => stdout += data);
    jscodeshift.stderr.on('data', data => stderr += data);
    jscodeshift.on('close', code => resolve([stdout, stderr, code]));
    if (stdin) {
      jscodeshift.stdin.write(stdin);
    }
    jscodeshift.stdin.end();
  });
}

describe('jscodeshift CLI', () => {

  it('calls the transform and file information', () => {
    const sourceA = createTempFileWith('a', 'sourceA', '.js');
    const sourceB = createTempFileWith('b\n', 'sourceB', '.js');
    const sourceC = createTempFileWith('c', 'sourceC', '.js');
    const transformA = createTransformWith(
      'return "transform" + fileInfo.source;'
    );
    const transformB = createTransformWith(
      'return fileInfo.path;'
    );

    return Promise.all([
      run(['-t', transformA, sourceA, sourceB]).then(
        out => {
          expect(out[1]).toBe('');
          expect(readFile(sourceA)).toBe('transforma');
          expect(readFile(sourceB)).toBe('transformb\n');
        }
      ),
      run(['-t', transformB, sourceC]).then(
        out => {
          expect(out[1]).toBe('');
          expect(readFile(sourceC)).toBe(sourceC);
        }
      )
    ]);
  });

  it('takes file list from stdin if --stdin is set', () => {
    const sourceA = createTempFileWith('a', 'sourceA', '.js');
    const sourceB = createTempFileWith('b\n', 'sourceB', '.js');
    const sourceC = createTempFileWith('c', 'sourceC', '.js');
    const transformA = createTransformWith(
      'return "transform" + fileInfo.source;'
    );

    return run(['--stdin', '-t', transformA], [sourceA, sourceB, sourceC].join('\n')).then(
      out => {
        expect(out[1]).toBe('');
        expect(readFile(sourceA)).toBe('transforma');
        expect(readFile(sourceB)).toBe('transformb\n');
        expect(readFile(sourceC)).toBe('transformc');
      }
    );
  });

  it('does not transform files in a dry run', () => {
    const sourceA = createTempFileWith('a', 'sourceA', '.js');
    const transform = createTransformWith(
      'return "transform" + fileInfo.source;'
    );
    return run(['-t', transform, '-d', sourceA]).then(
      () => {
        expect(readFile(sourceA).toString()).toBe('a');
      }
    );
  });

  describe.each([false, true])('--run-in-band=%s', runInBand => {
    const mode = runInBand ? ['--run-in-band'] : [];

    it.each([false, true])(
      'returns exit code 1 on transform errors with --silent=%s',
      async silent => {
        const source = createTempFileWith('a', undefined, '.js');
        const transform = createTransformWith(
          'throw new Error("expected failure");'
        );
        const args = ['--no-babel', '--fail-on-error', '-t', transform];
        if (silent) args.push('--silent');
        const out = await run(args.concat(mode, source));
        expect(out[0]).toContain('Transformation error (expected failure)');
        expect(out[2]).toBe(1);
      }
    );

    it('returns exit code 0 when a silent transform succeeds', async () => {
      const source = createTempFileWith('a', undefined, '.js');
      const transform = createTransformWith('return fileInfo.source;');
      const out = await run([
        '--no-babel', '--silent', '--fail-on-error', '-t', transform,
      ].concat(mode, source));
      expect(out[0]).toBe('');
      expect(out[2]).toBe(0);
    });

    it('returns exit code 0 on errors without --fail-on-error', async () => {
      const source = createTempFileWith('a', undefined, '.js');
      const transform = createTransformWith(
        'throw new Error("expected failure");'
      );
      const out = await run([
        '--no-babel', '--silent', '-t', transform,
      ].concat(mode, source));
      expect(out[0]).toContain('Transformation error (expected failure)');
      expect(out[2]).toBe(0);
    });
  });

  describe('Babel', () => {

    // Verifiers that ES6 features are supported either natively or via Babel
    it('supports ES6 features in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith(
        'const a = 42; return a;'
      );
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          () => {
            expect(readFile(sourceA).toString())
              .toEqual('42');
          }
        ),
      ]);
    });

    // Verifies that spread is supported, either natively over via Babel
    it('supports property spread in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith(
        'const a = {...{foo: 42}, bar: 21}; return a.foo;'
      );
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          () => {
            expect(readFile(sourceA).toString())
              .toEqual('42');
          }
        ),
      ]);
    });

    it('supports class properties in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith(`
        return (class {
          x = 42;
        }).toString();
      `);
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          () => {
            expect(readFile(sourceA).toString())
              .toMatch(/\(this,\s*['"]x['"]/);
          }
        ),
      ]);
    });

    it('supports flow type annotations in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith(
        'return (function() { "use strict"; const a: number = 42; }).toString();'
      );
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          () => {
            expect(readFile(sourceA).toString())
              .toMatch(/a\s*=\s*42/);
          }
        ),
      ]);
    });

    it('supports Typescript type annotations in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith(
        'return (function() { "use strict"; function foo(x: string): x is string {}}).toString();',
        '.ts'
      );
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          args => {
            expect(readFile(sourceA).toString())
              .toMatch(/function\s+foo\(x\)\s*{}/);
          }
        ),
      ]);
    });

    it('transpiles imported Typescript files in transform files', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const helper = createTempFileWith(
        'module.exports = function(x: string): x is string {};',
        undefined,
        '.ts'
      );
      const transform = createTransformWith(
        `return require('${helper}').toString();`,
        '.ts'
      );
      return Promise.all([
        run(['-t', transform, sourceA]).then(
          args => {
            expect(readFile(sourceA).toString())
              .toMatch(/function\s*\(x\)\s*{}/);
          }
        ),
      ]);
    });

  });

  it('passes jscodeshift and stats the transform function', () => {
    const sourceA = createTempFileWith('a', 'sourceA', '.js');
    const transform = createTransformWith([
      '  return String(',
      '    typeof api.jscodeshift === "function" &&',
      '    typeof api.stats === "function"',
      '  );',
    ].join('\n'));
    return run(['-t', transform, sourceA]).then(
      () => {
        expect(readFile(sourceA).toString()).toBe('true');
      }
    );
  });

  it('passes options along to the transform', () => {
    const sourceA = createTempFileWith('a', 'sourceA', '.js');
    const transform = createTransformWith('return options.foo;');
    return run(['-t', transform, '--foo=42', sourceA]).then(
      () => {
        expect(readFile(sourceA).toString()).toBe('42');
      }
    );
  });
  it('does not stall with too many files', () => {
    const sources = [];
    for (let i = 0; i < 100; i++) {
      sources.push(createTempFileWith('a'));
    }
    const transform = createTransformWith('');
    return run(['-t', transform, '--foo=42'].concat(sources)).then(
      () => {
        expect(true).toBe(true);
      }
    );
  });

  describe('ignoring', () => {
    const transform = createTransformWith(
      'return "transform" + fileInfo.source;'
    );
    let sources = [];

    beforeEach(() => {
      sources = [];
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const testIgnoreFile = createTempFileWith('a', 'a-test', '.js');
      sources.push(sourceA);
      sources.push(testIgnoreFile);
      // sources.push(createTempFileWith('b', 'src/lib/b.js'));
    });

    it('supports basic glob', () => {
      const pattern = '*-test.js';
      return run(['-t', transform, '--ignore-pattern', pattern].concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('transforma');
          expect(readFile(sources[1]).toString()).toBe('a');
        }
      );
    });

    it('supports filename match', () => {
      const pattern = 'sourceA.js';
      return run(['-t', transform, '--ignore-pattern', pattern].concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('a');
          expect(readFile(sources[1]).toString()).toBe('transforma');
        }
      );
    });

    it('accepts a list of patterns', () => {
      const patterns = ['--ignore-pattern', 'sourceA.js', '--ignore-pattern', '*-test.js'];
      return run(['-t', transform].concat(patterns).concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('a');
          expect(readFile(sources[1]).toString()).toBe('a');
        }
      );
    });

    it('sources ignore patterns from configuration file', () => {
      const patterns = ['sub/dir/', '*-test.js'];
      const gitignore = createTempFileWith(patterns.join('\n'), '.gitignore');
      sources.push(createTempFileWith('subfile', 'sub/dir/file.js'));

      return run(['-t', transform, '--ignore-config', gitignore].concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('transforma');
          expect(readFile(sources[1]).toString()).toBe('a');
          expect(readFile(sources[2]).toString()).toBe('subfile');
        }
      );
    });

    it('sources ignore patterns from configuration file', () => {
      const patterns = ['sub/dir/', '*-test.js'];
      const gitignore = createTempFileWith(patterns.join('\n'), '.gitignore');
      sources.push(createTempFileWith('subfile', 'sub/dir/file.js'));

      return run(['-t', transform, '--ignore-config', gitignore].concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('transforma');
          expect(readFile(sources[1]).toString()).toBe('a');
          expect(readFile(sources[2]).toString()).toBe('subfile');
        }
      );
    });

    it('sources ignore patterns from a root directory\'s .gitignore file', () => {
      // This test is a little different from the one above only in that we have
      // to simulate automatically hitting up the .gitignore file from the current
      // directory that the codeshift process is running from
      const patterns = ['sub/dir/', '*-test.js'];
      const gitignore = createTempFileWith(patterns.join('\n'), '.gitignore');
      sources.push(createTempFileWith('subfile', 'sub/dir/file.js'));

      // Make the temp directory with our test files the current working directory
      let currPath = process.cwd();
      let tempDirPath = path.dirname(sources[0]);
      process.chdir(tempDirPath);;

      return run(['-t', transform, '--gitignore'].concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('transforma');
          expect(readFile(sources[1]).toString()).toBe('a');
          expect(readFile(sources[2]).toString()).toBe('subfile');
        }
      )
      .catch((err) => {
        console.log(err);
      })
      .finally(() => {
        process.chdir(currPath);
      })
    });

    it('accepts a list of configuration files', () => {
      const gitignore = createTempFileWith(['sub/dir/'].join('\n'), '.gitignore');
      const eslintignore = createTempFileWith(['**/*test.js', 'sourceA.js'].join('\n'), '.eslintignore');
      const configs = ['--ignore-config', gitignore, '--ignore-config', eslintignore];
      sources.push(createTempFileWith('subfile', 'sub/dir/file.js'));

      return run(['-t', transform].concat(configs).concat(sources)).then(
        () => {
          expect(readFile(sources[0]).toString()).toBe('a');
          expect(readFile(sources[1]).toString()).toBe('a');
          expect(readFile(sources[2]).toString()).toBe('subfile');
        }
      );
    });
  });

  describe('glob paths', () => {
    // https://github.com/facebook/jscodeshift/issues/439
    const transform = createTransformWith(
      'return "transform" + fileInfo.source;'
    );
    let root;

    function write(name) {
      const file = path.join(root, name);
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file, 'a');
    }

    function transformed(name) {
      return readFile(path.join(root, name)) === 'transforma';
    }

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'jscodeshift-glob-'));
      write('src/top.stories.js');
      write('src/a/b/nested.stories.js');
      write('src/a/b/other.js');
    });

    afterEach(() => {
      fs.rmSync(root, {recursive: true, force: true});
    });

    it('transforms only the files that match', async () => {
      const out = await run(
        ['-t', transform, 'src/**/*.stories.js'], null, root
      );
      expect(out[1]).toBe('');
      expect(transformed('src/top.stories.js')).toBe(true);
      expect(transformed('src/a/b/nested.stories.js')).toBe(true);
      expect(transformed('src/a/b/other.js')).toBe(false);
    });

    it('supports absolute and parent directory patterns', async () => {
      await run(['-t', transform, path.join(root, 'src/*.js')]);
      expect(transformed('src/top.stories.js')).toBe(true);
      expect(transformed('src/a/b/nested.stories.js')).toBe(false);

      await run(
        ['-t', transform, '../a/**/other.js'], null, path.join(root, 'src/a')
      );
      expect(transformed('src/a/b/other.js')).toBe(true);
      expect(transformed('src/a/b/nested.stories.js')).toBe(false);
    });

    it('respects --extensions and --ignore-pattern', async () => {
      write('src/a/b/nested.stories.ts');
      await run(
        [
          '-t', transform, '--extensions=js', '--ignore-pattern=top.*',
          'src/**/*.stories.*',
        ],
        null,
        root
      );
      expect(transformed('src/a/b/nested.stories.js')).toBe(true);
      expect(transformed('src/a/b/nested.stories.ts')).toBe(false);
      expect(transformed('src/top.stories.js')).toBe(false);
    });

    it('prefers an existing path over a pattern', async () => {
      write('src/[id].js');
      write('src/i.js');
      await run(['-t', transform, 'src/[id].js'], null, root);
      expect(transformed('src/[id].js')).toBe(true);
      expect(transformed('src/i.js')).toBe(false);
    });

    it.each(['src/**/*.nope.js', 'missing/**/*.js', '!src/**/*.js'])(
      'skips %s',
      async pattern => {
        const out = await run(['-t', transform, pattern], null, root);
        expect(out[1]).toContain(`Skipping path ${pattern} which does not exist`);
        expect(out[0]).toContain('No files selected');
        expect(transformed('src/top.stories.js')).toBe(false);
        expect(out[2]).toBe(0);
      }
    );
  });

  describe('output', () => {
    it('shows workers info and stats at the end by default', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith('return null;');
      return run(['-t', transform, sourceA]).then(
        out => {
          expect(out[0]).toContain('Processing 1 files...');
          expect(out[0]).toContain('Spawning 1 workers...');
          expect(out[0]).toContain('Sending 1 files to free worker...');
          expect(out[0]).toContain('All done.');
          expect(out[0]).toContain('Results: ');
          expect(out[0]).toContain('Time elapsed: ');
        }
      );
    });

    it('does not ouput anything in silent mode', () => {
      const sourceA = createTempFileWith('a', 'sourceA', '.js');
      const transform = createTransformWith('return null;');
      return run(['-t', transform, '-s', sourceA]).then(
        out => {
          expect(out[0]).toEqual('');
        }
      );
    });
  });

  xdescribe('--parser=ts', () => {
    it('parses TypeScript sources', () => {
      const source = createTempFileWith('type Foo = string | string[];', 'source', '.ts');

      const transform = createTransformWith(
        'api.jscodeshift(fileInfo.source)\n { return "changed" };'
      );
      return run([
        '-t', transform,
        '--parser', 'ts',
        '--run-in-band',
        source,
      ]).then(
        out => {
          expect(out[0]).not.toContain('Transformation error');
          expect(readFile(source)).toEqual('changed');
        }
      );
    });
  });

  describe('--parser-config', () => {
    it('allows custom parser settings to be passed', () => {
      // @decorators before export are not supported in the current default
      // config
      const source = createTempFileWith('@foo\nexport class Bar {}', 'source', '.js');
      const parserConfig = createTempFileWith(JSON.stringify({
        sourceType: 'module',
        tokens: true,
        plugins: [
          ['decorators', {decoratorsBeforeExport: true}],
        ],
      }));
      const transform = createTransformWith(
        'api.jscodeshift(fileInfo.source)\n { return "changed" };'
      );
      return run([
        '-t', transform,
        '--parser-config', parserConfig,
        '--parser', 'babylon',
        '--run-in-band',
        source,
      ]).then(
        out => {
          expect(out[0]).not.toContain('Transformation error');
          expect(readFile(source)).toEqual('changed');
        }
      );
    });
  });

});
