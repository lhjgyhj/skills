import { cli } from './lib/common.mjs'
import { runCheck } from './lib/run-check.mjs'

cli(args => runCheck(args, 'structure'))
