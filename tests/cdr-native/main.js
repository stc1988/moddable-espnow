import { runChecks } from "cdr-checks";
import { runIMUChecks } from "cdr-imu-checks";

runChecks();
runIMUChecks();
trace("CDR_TESTS_DONE\n");
