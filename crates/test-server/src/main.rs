fn main() {
    let server = fixture::Server::start();
    println!("{}", server.base);
    loop {
        std::thread::park()
    }
}
