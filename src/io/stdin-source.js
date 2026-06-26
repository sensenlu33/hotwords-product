'use strict';

const readline = require('readline');

/**
 * Standard input data source. Reads from stdin line by line.
 *
 * Equivalent to the C++ StdinDataSource in the original design.
 */
class StdinSource {
  /**
   * @param {function(string):void} onLine - called for each input line
   * @returns {Promise<void>}
   */
  static async process(onLine) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false,
    });

    for await (const line of rl) {
      onLine(line);
    }
  }
}

module.exports = { StdinSource };
