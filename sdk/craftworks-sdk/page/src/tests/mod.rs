//! The page's unit tests, a file per subject. (Tests through its public surface are in `page/tests/`.)

use super::*;

mod background_lane;
mod clock_origin;
mod confirm_held;
mod confirmed_once;
mod deadline_table;
mod head_floor;
mod head_judgement_cells;
mod head_refused_order;
mod held_batch;
mod node_get_silent;
mod not_sent;
mod parked_get;
mod reconnect;
mod recording;
mod repair_put;
mod root_lost;
mod rto_queue;
mod rto_rearm;
mod rto_rearm_queue;
mod said;
mod unneeded_gets;
mod window_loss;
