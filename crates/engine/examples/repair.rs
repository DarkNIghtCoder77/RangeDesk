//! Command-line parity check for the desktop's Repair video action.
fn main() {
    let file = std::env::args_os()
        .nth(1)
        .expect("Provide a local test video");
    match rangedesk_engine::repair_video(std::path::Path::new(&file)) {
        Ok(result) => println!("{}", result.display()),
        Err(problem) => {
            eprintln!("{problem}");
            std::process::exit(1);
        }
    }
}
