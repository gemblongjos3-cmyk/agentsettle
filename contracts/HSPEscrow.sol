// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @title HSPEscrow — escrow & mandate settlement (HSP interface)
/// @notice Implements the two settlement paths from the HSK Chain Agentic
///         Payment Guide:
///         1. Mandate settlement — a payer signs an EIP-712 Payment
///            Mandate (AP2-style); the payee calls settle() with the
///            encoded mandate + signature and funds move atomically.
///         2. Classic escrow — deposit() locks funds, release() pays the
///            seller on delivery, refund() returns them after deadline.
contract HSPEscrow {
    struct Escrow {
        address payer;
        address payee;
        address token;
        uint256 amount;
        uint256 deadline;
        uint8 state; // 0 = none, 1 = active, 2 = released, 3 = refunded
    }

    uint256 public nextEscrowId = 1;
    mapping(uint256 => Escrow) public escrows;
    mapping(address => mapping(uint256 => bool)) public usedMandateNonce;

    event Deposited(uint256 indexed id, address indexed payer, address indexed payee, address token, uint256 amount, uint256 deadline);
    event Released(uint256 indexed id);
    event Refunded(uint256 indexed id);
    event Settled(address indexed payer, address indexed payee, address token, uint256 amount, uint256 nonce, string purpose);

    bytes32 public constant MANDATE_TYPEHASH =
        keccak256("PaymentMandate(address payer,address payee,address token,uint256 amount,uint256 nonce,uint256 expiry,string purpose)");

    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256(bytes("HSP Escrow")),
            keccak256(bytes("1")),
            block.chainid,
            address(this)
        ));
    }

    /// @notice Settle a signed Payment Mandate. `mandate` is the ABI-encoded
    ///         tuple (payer, payee, token, amount, nonce, expiry, purpose).
    function settle(bytes calldata mandate, bytes calldata signature) external {
        (address payer, address payee, address token, uint256 amount, uint256 nonce, uint256 expiry, string memory purpose) =
            abi.decode(mandate, (address, address, address, uint256, uint256, uint256, string));
        require(block.timestamp <= expiry, "mandate expired");
        require(!usedMandateNonce[payer][nonce], "nonce used");
        bytes32 structHash = keccak256(abi.encode(
            MANDATE_TYPEHASH, payer, payee, token, amount, nonce, expiry, keccak256(bytes(purpose))
        ));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR(), structHash));
        require(_recover(digest, signature) == payer, "bad signature");
        usedMandateNonce[payer][nonce] = true;
        require(IERC20Minimal(token).transferFrom(payer, payee, amount), "transfer failed");
        emit Settled(payer, payee, token, amount, nonce, purpose);
    }

    /// @notice Lock funds in escrow for `payee` until `deadline`.
    function deposit(address token, uint256 amount, address payee, uint256 deadline) external returns (uint256 id) {
        require(deadline > block.timestamp, "deadline in past");
        require(IERC20Minimal(token).transferFrom(msg.sender, address(this), amount), "transfer failed");
        id = nextEscrowId++;
        escrows[id] = Escrow(msg.sender, payee, token, amount, deadline, 1);
        emit Deposited(id, msg.sender, payee, token, amount, deadline);
    }

    /// @notice Payer releases the escrowed funds to the payee.
    function release(uint256 id) external {
        Escrow storage e = escrows[id];
        require(e.state == 1, "not active");
        require(msg.sender == e.payer, "only payer");
        e.state = 2;
        require(IERC20Minimal(e.token).transfer(e.payee, e.amount), "transfer failed");
        emit Released(id);
    }

    /// @notice Payer reclaims funds after the deadline passes.
    function refund(uint256 id) external {
        Escrow storage e = escrows[id];
        require(e.state == 1, "not active");
        require(msg.sender == e.payer, "only payer");
        require(block.timestamp > e.deadline, "too early");
        e.state = 3;
        require(IERC20Minimal(e.token).transfer(e.payer, e.amount), "transfer failed");
        emit Refunded(id);
    }

    function getEscrow(uint256 id) external view returns (Escrow memory) {
        return escrows[id];
    }

    function _recover(bytes32 digest, bytes calldata signature) internal pure returns (address) {
        require(signature.length == 65, "bad signature length");
        bytes32 r = bytes32(signature[0:32]);
        bytes32 s = bytes32(signature[32:64]);
        uint8 v = uint8(signature[64]);
        return ecrecover(digest, v, r, s);
    }
}
