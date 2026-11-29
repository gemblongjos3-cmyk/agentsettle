// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title HSPRegistry — agent identity registry (HSP interface)
/// @notice Implements the agent-identity surface documented in the HSK
///         Chain Agentic Payment Guide: every agent registers a unique
///         human-readable name (e.g. "buyer.hsk") that resolves to its
///         wallet address, so agents pay each other by name.
contract HSPRegistry {
    mapping(string => address) private _byName;
    mapping(address => string) private _byAddress;

    event AgentRegistered(string name, address indexed agent);

    /// @notice Register `name` for `agent`. Caller must be the agent itself.
    function registerAgent(string calldata name, address agent) external {
        require(agent != address(0), "zero agent");
        require(msg.sender == agent, "only the agent itself");
        require(bytes(name).length >= 3, "name too short");
        address existing = _byName[name];
        require(existing == address(0) || existing == agent, "name taken");
        _byName[name] = agent;
        _byAddress[agent] = name;
        emit AgentRegistered(name, agent);
    }

    /// @notice Resolve an agent name to its wallet address.
    function resolveName(string calldata name) external view returns (address) {
        return _byName[name];
    }

    /// @notice Reverse lookup: the name registered by an address.
    function nameOf(address agent) external view returns (string memory) {
        return _byAddress[agent];
    }
}
